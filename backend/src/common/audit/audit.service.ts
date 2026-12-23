import { Injectable } from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { AuditLog } from './audit.entity';
import { Actor } from '../decorators';

export interface AuditEntry {
  action:
    | 'create' | 'update' | 'delete' | 'login' | 'approve' | 'lock' | 'reopen' | 'return' | 'reject' | 'pay' | 'callback' | 'other'
    | 'read' | 'submit' | 'resubmit' | 'moderate' | 'generate' | 'send' | 'mark' | 'sync' | 'open' | 'close';
  table: string;
  recordId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
}

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  // Pass a manager when the write happens inside a transaction, so the audit row commits with it.
  async record(actor: Actor | null, entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const row = {
      schoolId: actor?.schoolId ?? null,
      userId: actor?.userId ?? null,
      action: entry.action,
      tableName: entry.table,
      recordId: entry.recordId ?? null,
      oldValue: entry.oldValue ?? null,
      newValue: entry.newValue ?? null,
      ip: actor?.ip ?? null,
    };
    // The table's jsonb columns accept null, which TypeORM's insert typing does not express.
    const values = row as unknown as Parameters<Repository<AuditLog>['insert']>[0];
    if (manager) {
      await manager.getRepository(AuditLog).insert(values);
    } else {
      await this.repo.insert(values);
    }
  }

  async list(schoolId: string, opts: { table?: string; limit: number }): Promise<AuditLog[]> {
    const qb = this.repo
      .createQueryBuilder('a')
      .where('a.school_id = :schoolId', { schoolId })
      .orderBy('a.id', 'DESC')
      .limit(Math.min(opts.limit, 500));
    if (opts.table) qb.andWhere('a.table_name = :table', { table: opts.table });
    return qb.getMany();
  }
}
