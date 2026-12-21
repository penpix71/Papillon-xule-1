import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../decorators';
import {
  ALL_PERMISSIONS,
  DENIED,
  EDITABLE_PAGES,
  PAGE_CATALOG,
  PermissionName,
  RESTRICTED,
  RoleCode,
  RoleCodes,
  resolveTable,
} from '../permissions';
import { GrantChangeDto } from './dto';
import { RoleGrant } from './role-grant.entity';

const CACHE_MS = 30_000;

// Turns the stored overrides into what each role can do. Requests read this on every call,
// so the cache is cleared whenever the admin changes a grant.
@Injectable()
export class AccessService {
  private readonly cache = new Map<string, { at: number; table: Map<RoleCode, Set<string>> }>();

  constructor(
    @InjectRepository(RoleGrant) private readonly grants: Repository<RoleGrant>,
    private readonly audit: AuditService,
  ) {}

  async table(schoolId: string): Promise<Map<RoleCode, Set<string>>> {
    const hit = this.cache.get(schoolId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.table;
    const rows = await this.grants.find({ where: { schoolId } });
    const table = resolveTable(rows);
    this.cache.set(schoolId, { at: Date.now(), table });
    return table;
  }

  async forRoles(schoolId: string, roles: string[]): Promise<string[]> {
    const table = await this.table(schoolId);
    const out = new Set<string>();
    for (const r of roles) {
      for (const p of table.get(r as RoleCode) ?? []) out.add(p);
    }
    return [...out];
  }

  async matrix(schoolId: string) {
    const table = await this.table(schoolId);
    const grants: Record<string, Record<string, boolean>> = {};
    for (const role of RoleCodes) {
      grants[role] = {};
      for (const p of ALL_PERMISSIONS) grants[role][p] = table.get(role)?.has(p) ?? false;
    }
    return {
      pages: Object.entries(PAGE_CATALOG).map(([page, actions]) => ({ page, actions: [...actions] })),
      roles: RoleCodes,
      grants,
      // Shown in the admin screen as locked. The server enforces them too.
      fixed: { restricted: RESTRICTED, denied: DENIED },
    };
  }

  async setGrants(actor: Actor, changes: GrantChangeDto[]) {
    const known = new Set<string>(ALL_PERMISSIONS);
    for (const c of changes) {
      if (!(RoleCodes as readonly string[]).includes(c.roleCode)) {
        throw new BadRequestException(`Unknown role: ${c.roleCode}`);
      }
      if (!known.has(c.permission)) throw new BadRequestException(`Unknown permission: ${c.permission}`);
      if (!c.granted) continue;
      const allowed = RESTRICTED[c.permission as PermissionName];
      if (allowed && !allowed.includes(c.roleCode as RoleCode)) {
        throw new BadRequestException(`${c.permission} can only be given to: ${allowed.join(', ')}`);
      }
      if ((DENIED[c.roleCode as RoleCode] ?? []).includes(c.permission as PermissionName)) {
        throw new BadRequestException(`${c.roleCode} can never be given ${c.permission}`);
      }
    }

    await this.grants.manager.transaction(async (m) => {
      const repo = m.getRepository(RoleGrant);
      for (const c of changes) {
        const existing = await repo.findOne({
          where: { schoolId: actor.schoolId, roleCode: c.roleCode, permission: c.permission },
        });
        const before = existing ? existing.granted : null;
        if (before === c.granted) continue;
        if (existing) {
          existing.granted = c.granted;
          await repo.save(existing);
        } else {
          await repo.save(repo.create({ schoolId: actor.schoolId, roleCode: c.roleCode, permission: c.permission, granted: c.granted }));
        }
        await this.audit.record(
          actor,
          {
            action: 'update',
            table: 'role_grants',
            recordId: c.roleCode,
            oldValue: { permission: c.permission, granted: before },
            newValue: { permission: c.permission, granted: c.granted },
          },
          m,
        );
      }

      // Every page with an edit action keeps at least one role that can edit it.
      // If a change would leave a page with no editor, the whole change is rolled back.
      const rows = await repo.find({ where: { schoolId: actor.schoolId } });
      const table = resolveTable(rows);
      const orphaned = EDITABLE_PAGES.filter((page) => !RoleCodes.some((r) => table.get(r)?.has(`${page}.edit`)));
      if (orphaned.length) {
        throw new BadRequestException(`Each page needs at least one role that can edit it. Not yet: ${orphaned.join(', ')}`);
      }
    });

    this.cache.delete(actor.schoolId);
    return this.matrix(actor.schoolId);
  }
}
