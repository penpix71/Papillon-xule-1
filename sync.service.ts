import { HttpException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { AttendanceService } from '../attendance/attendance.service';
import { AssessmentsService } from '../assessments/assessments.service';
import { SyncReceipt } from './sync.entities';
import { SyncItemDto } from './dto';

export type SyncOutcome =
  | { status: 'applied'; applied: number; conflicts: unknown[] }
  | { status: 'partial'; applied: number; conflicts: unknown[] }
  | { status: 'rejected'; reason: string };

// Each item is checked against the same permissions and rules as the normal screens.
// Sync does not get a shortcut around them.
@Injectable()
export class SyncService {
  constructor(
    @InjectRepository(SyncReceipt) private readonly receipts: Repository<SyncReceipt>,
    private readonly attendance: AttendanceService,
    private readonly assessments: AssessmentsService,
  ) {}

  async batch(actor: Actor, items: SyncItemDto[]) {
    requirePermission(actor, Perm.sync.use);
    const results: (SyncOutcome & { clientId: string; duplicate: boolean })[] = [];
    for (const item of items) {
      const prior = await this.receipts.findOne({ where: { schoolId: actor.schoolId, clientId: item.clientId } });
      if (prior) {
        results.push({ ...(prior.outcome as SyncOutcome), clientId: item.clientId, duplicate: true });
        continue;
      }
      const outcome = await this.apply(actor, item);
      await this.receipts.save(
        this.receipts.create({
          schoolId: actor.schoolId,
          clientId: item.clientId,
          kind: item.kind,
          outcome: outcome as unknown as Record<string, unknown>,
          userId: actor.userId,
        }),
      );
      results.push({ ...outcome, clientId: item.clientId, duplicate: false });
    }
    return results;
  }

  private async apply(actor: Actor, item: SyncItemDto): Promise<SyncOutcome> {
    try {
      if (item.kind === 'attendance') {
        const p = item.payload as { classId: string; date: string; entries: { learnerId: string; status: string; baseUpdatedAt?: string }[] };
        const r = await this.attendance.saveRegister(actor, p);
        return r.conflicts.length
          ? { status: 'partial', applied: r.applied, conflicts: r.conflicts }
          : { status: 'applied', applied: r.applied, conflicts: [] };
      }
      const p = item.payload as { assessmentId: string; entries: { learnerId: string; score?: number | null; absent?: boolean; baseUpdatedAt?: string }[] };
      const r = await this.assessments.enterMarks(actor, p.assessmentId, p.entries);
      return r.conflicts.length
        ? { status: 'partial', applied: r.applied, conflicts: r.conflicts }
        : { status: 'applied', applied: r.applied, conflicts: [] };
    } catch (e) {
      // Permission, lock and validation errors are final answers for this item.
      // Anything else (for example the database being down) is not stored, so the device retries it later.
      if (e instanceof HttpException) return { status: 'rejected', reason: e.message };
      throw e;
    }
  }
}
