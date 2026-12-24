import { ForbiddenException } from '@nestjs/common';

// Every page, and the actions that exist on it. Each action becomes a permission "page.action".
// The admin grants or removes these per role. `view` also covers "read".
export const PAGE_CATALOG = {
  dashboard: ['view', 'print', 'share'],
  users: ['view', 'edit', 'print', 'share', 'message'],
  // close = open and close academic years and terms. The head teacher holds it by default.
  school: ['view', 'edit', 'print', 'share', 'close'],
  learners: ['view', 'edit', 'print', 'share', 'save', 'message'],
  medical: ['view', 'edit', 'print', 'share', 'save', 'message'],
  admissions: ['view', 'edit', 'decide', 'print', 'share', 'delete', 'message'],
  attendance: ['view', 'edit', 'print', 'share', 'save', 'message'],
  // delegate = DOS asks to enter a subject's marks for a teacher; approve = head teacher decides; report = print the MOT and EOT reports.
  marks: ['view', 'setup', 'edit', 'moderate', 'lock', 'reopen', 'print', 'share', 'save', 'delegate', 'approve', 'report'],
  reports: ['view', 'edit', 'generate', 'approve', 'print', 'share', 'save', 'message'],
  fees: ['view', 'edit', 'record', 'print', 'share', 'save', 'message'],
  expenses: ['view', 'edit', 'approve', 'pay', 'print', 'share', 'save', 'delete'],
  messages: ['view', 'message', 'share', 'delete'],
  // Audit is read-only for everyone. The database blocks changes, so no action can edit it.
  audit: ['view', 'print', 'save'],
  // Modules added after the core pilot.
  timetable: ['view', 'edit', 'print', 'share', 'save'],
  lessons: ['view', 'edit', 'approve', 'print', 'share', 'save'],
  cbc: ['view', 'edit', 'print', 'share', 'save'],
  uneb: ['view', 'edit', 'submit', 'print', 'share', 'save'],
  discipline: ['view', 'edit', 'decide', 'print', 'share', 'save', 'message', 'delete'],
  counselling: ['view', 'edit', 'print'],
  payroll: ['view', 'edit', 'approve', 'pay', 'print', 'share', 'save'],
  hr: ['view', 'edit', 'approve', 'print', 'share', 'save'],
  boarding: ['view', 'edit', 'print', 'share', 'save', 'message'],
  sickbay: ['view', 'edit', 'print', 'share', 'save', 'message'],
  transport: ['view', 'edit', 'print', 'share', 'save', 'message'],
  feeding: ['view', 'edit', 'print', 'share', 'save'],
  library: ['view', 'edit', 'issue', 'print', 'share', 'save', 'message'],
  lab: ['view', 'edit', 'print', 'share', 'save'],
  store: ['view', 'edit', 'approve', 'print', 'share', 'save'],
  sports: ['view', 'edit', 'print', 'share', 'save', 'message'],
  analytics: ['view', 'print', 'share', 'save'],
  bog: ['view', 'print', 'share', 'save'],
  // The parent portal: a parent sees only the learners linked to their account.
  portal: ['view'],
  sync: ['use'],
} as const;

export type Page = keyof typeof PAGE_CATALOG;
type ActionOf<P extends Page> = (typeof PAGE_CATALOG)[P][number];
export type PermissionName = { [P in Page]: `${P}.${ActionOf<P>}` }[Page];

// Typed names for use in code: Perm.learners.view === 'learners.view'.
export const Perm = Object.fromEntries(
  (Object.keys(PAGE_CATALOG) as Page[]).map((page) => [
    page,
    Object.fromEntries((PAGE_CATALOG[page] as readonly string[]).map((a) => [a, `${page}.${a}`])),
  ]),
) as { [P in Page]: { [A in ActionOf<P>]: `${P}.${A}` } };

export const ALL_PERMISSIONS: PermissionName[] = (Object.keys(PAGE_CATALOG) as Page[]).flatMap((page) =>
  (PAGE_CATALOG[page] as readonly string[]).map((a) => `${page}.${a}` as PermissionName),
);

export const RoleCodes = [
  'head_teacher',
  'dos',
  'hod',
  'class_teacher',
  'teacher',
  'bursar',
  'registrar',
  'nurse',
  'it_admin',
  'librarian',
  'storekeeper',
  'warden',
  'counsellor',
  'lab_technician',
  'sports_master',
  'transport_officer',
  'parent',
] as const;
export type RoleCode = (typeof RoleCodes)[number];

const grant = (page: Page, ...actions: string[]): PermissionName[] =>
  actions.map((a) => `${page}.${a}` as PermissionName);

// Starting point for every school. The admin changes these per role; overrides are stored in role_grants.
export const DEFAULT_GRANTS: Record<RoleCode, PermissionName[]> = {
  head_teacher: ALL_PERMISSIONS,
  dos: [
    ...grant('dashboard', 'view', 'print', 'share'),
    ...grant('learners', 'view', 'edit', 'print', 'share', 'save', 'message'),
    ...grant('admissions', 'view', 'edit', 'decide', 'print', 'share', 'message'),
    ...grant('attendance', 'view', 'print', 'share', 'message'),
    ...grant('marks', 'view', 'moderate', 'lock', 'reopen', 'print', 'share', 'save', 'delegate', 'report'),
    ...grant('reports', 'view', 'edit', 'generate', 'print', 'share', 'save', 'message'),
    ...grant('fees', 'view', 'print', 'share', 'save'),
    ...grant('expenses', 'edit'),
    ...grant('messages', 'view', 'message', 'share'),
    ...grant('sync', 'use'),
  ],
  hod: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('attendance', 'view'),
    ...grant('marks', 'view', 'setup', 'moderate', 'print', 'share', 'save'),
    ...grant('reports', 'view'),
    ...grant('expenses', 'edit'),
    ...grant('messages', 'message'),
    ...grant('sync', 'use'),
  ],
  class_teacher: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view', 'print'),
    ...grant('attendance', 'view', 'edit', 'print', 'message'),
    ...grant('marks', 'view'),
    ...grant('reports', 'view', 'edit', 'print'),
    ...grant('messages', 'message'),
    ...grant('expenses', 'edit'),
    ...grant('sync', 'use'),
  ],
  teacher: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('attendance', 'view', 'edit'),
    ...grant('marks', 'view', 'setup', 'edit'),
    ...grant('expenses', 'edit'),
    ...grant('messages', 'message'),
    ...grant('sync', 'use'),
  ],
  bursar: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('fees', 'view', 'edit', 'record', 'print', 'share', 'save', 'message'),
    ...grant('expenses', 'view', 'edit', 'approve', 'pay', 'print', 'share', 'save'),
    ...grant('messages', 'view', 'message'),
  ],
  registrar: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view', 'edit', 'print', 'share', 'save', 'message'),
    ...grant('admissions', 'view', 'edit', 'decide', 'print', 'share', 'message'),
    ...grant('attendance', 'view'),
    ...grant('sync', 'use'),
  ],
  nurse: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('medical', 'view', 'edit', 'print', 'share', 'save', 'message'),
  ],
  it_admin: [
    ...grant('dashboard', 'view'),
    ...grant('users', 'view', 'edit', 'print', 'share', 'message'),
    ...grant('school', 'view', 'edit'),
    ...grant('audit', 'view', 'print', 'save'),
  ],
  librarian: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('library', 'view', 'edit', 'issue', 'print', 'share', 'save', 'message'),
    ...grant('sync', 'use'),
  ],
  storekeeper: [
    ...grant('dashboard', 'view'),
    ...grant('store', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('feeding', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('sync', 'use'),
  ],
  warden: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('boarding', 'view', 'edit', 'print', 'share', 'save', 'message'),
    ...grant('sickbay', 'view'),
    ...grant('sync', 'use'),
  ],
  counsellor: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('counselling', 'view', 'edit', 'print'),
    ...grant('discipline', 'view', 'message'),
    ...grant('sync', 'use'),
  ],
  lab_technician: [
    ...grant('dashboard', 'view'),
    ...grant('lab', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('sync', 'use'),
  ],
  sports_master: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('sports', 'view', 'edit', 'print', 'share', 'save', 'message'),
    ...grant('sync', 'use'),
  ],
  transport_officer: [
    ...grant('dashboard', 'view'),
    ...grant('learners', 'view'),
    ...grant('transport', 'view', 'edit', 'print', 'share', 'save', 'message'),
    ...grant('sync', 'use'),
  ],
  parent: [...grant('portal', 'view')],
};

// What the modules added after the core pilot give to roles that already existed. Head teacher already has everything.
const LATER_GRANTS: Partial<Record<RoleCode, PermissionName[]>> = {
  dos: [
    ...grant('timetable', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('lessons', 'view', 'edit', 'approve', 'print', 'share', 'save'),
    ...grant('cbc', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('uneb', 'view', 'print', 'share', 'save'),
    ...grant('discipline', 'view', 'edit', 'decide', 'print', 'share', 'save', 'message'),
    ...grant('hr', 'view'),
    ...grant('analytics', 'view', 'print', 'share', 'save'),
    ...grant('bog', 'view', 'print', 'share', 'save'),
  ],
  hod: [...grant('timetable', 'view'), ...grant('lessons', 'view')],
  class_teacher: [
    ...grant('timetable', 'view'),
    ...grant('lessons', 'view'),
    ...grant('cbc', 'view', 'edit', 'print', 'share', 'save'),
    ...grant('discipline', 'view', 'edit', 'message'),
  ],
  teacher: [
    ...grant('timetable', 'view'),
    ...grant('lessons', 'view', 'edit'),
    ...grant('cbc', 'view', 'edit'),
    ...grant('discipline', 'view', 'edit'),
    ...grant('lab', 'view', 'edit'),
  ],
  bursar: [
    ...grant('payroll', 'view', 'edit', 'pay', 'print', 'share', 'save'),
    ...grant('hr', 'view', 'print', 'share'),
    ...grant('store', 'view'),
    ...grant('transport', 'view'),
    ...grant('feeding', 'view'),
  ],
  registrar: [...grant('uneb', 'view', 'edit', 'submit', 'print', 'share', 'save')],
  nurse: [...grant('sickbay', 'view', 'edit', 'print', 'share', 'save', 'message')],
};
for (const [role, perms] of Object.entries(LATER_GRANTS) as [RoleCode, PermissionName[]][]) {
  DEFAULT_GRANTS[role].push(...perms);
}

// Everyone who works with classes, terms or learning areas needs to read the school setup.
// The admin can take this away per role.
for (const role of RoleCodes) {
  if (role !== 'head_teacher' && !DEFAULT_GRANTS[role].includes('school.view')) {
    DEFAULT_GRANTS[role].push('school.view');
  }
}

// Separation of duties. The admin cannot give these to roles outside the list.
export const RESTRICTED: Partial<Record<PermissionName, RoleCode[]>> = {
  'marks.lock': ['dos', 'head_teacher'],
  'marks.reopen': ['dos', 'head_teacher'],
  // Only the DOS asks for delegated entry or prints the term reports; only the head teacher approves delegation.
  'marks.delegate': ['dos'],
  'marks.report': ['dos'],
  'marks.approve': ['head_teacher'],
  'reports.approve': ['head_teacher'],
  // Counselling records are confidential: only the counsellor and the head teacher.
  'counselling.view': ['counsellor', 'head_teacher'],
  'counselling.edit': ['counsellor', 'head_teacher'],
  'counselling.print': ['counsellor', 'head_teacher'],
  // Separation of duties: the bursar prepares and pays payroll, the head approves it.
  'payroll.approve': ['head_teacher'],
  'payroll.pay': ['bursar', 'head_teacher'],
  'hr.approve': ['head_teacher', 'dos'],
  'discipline.decide': ['head_teacher', 'dos'],
  'uneb.submit': ['registrar', 'head_teacher', 'dos'],
  'lessons.approve': ['dos', 'head_teacher'],
  'store.approve': ['bursar', 'head_teacher'],
};

// Roles that can never hold these, whatever the admin sets.
export const DENIED: Partial<Record<RoleCode, PermissionName[]>> = {
  bursar: ['marks.setup', 'marks.edit', 'marks.moderate', 'marks.lock', 'marks.reopen'],
  teacher: ['fees.edit', 'fees.record'],
  class_teacher: ['fees.edit', 'fees.record'],
  hod: ['fees.edit', 'fees.record'],
  it_admin: ['medical.view', 'medical.edit', 'medical.print', 'medical.share', 'medical.save', 'medical.message'],
};

export interface GrantOverride {
  roleCode: string;
  permission: string;
  granted: boolean;
}

// Defaults, then the admin's overrides, then the fixed rules. Pure, so it can be unit tested.
export function resolveTable(overrides: GrantOverride[]): Map<RoleCode, Set<string>> {
  const table = new Map<RoleCode, Set<string>>();
  for (const role of RoleCodes) {
    const set = new Set<string>(DEFAULT_GRANTS[role]);
    for (const o of overrides) {
      if (o.roleCode !== role) continue;
      if (o.granted) set.add(o.permission);
      else set.delete(o.permission);
    }
    for (const p of DENIED[role] ?? []) set.delete(p);
    for (const [p, roles] of Object.entries(RESTRICTED) as [PermissionName, RoleCode[]][]) {
      if (!roles.includes(role)) set.delete(p);
    }
    table.set(role, set);
  }
  return table;
}

// Pages whose "edit" action exists. Each one must keep at least one role that can edit it.
export const EDITABLE_PAGES = (Object.keys(PAGE_CATALOG) as Page[]).filter((p) =>
  (PAGE_CATALOG[p] as readonly string[]).includes('edit'),
);

export function permissionsForRoles(table: Map<RoleCode, Set<string>>, roles: string[]): Set<string> {
  const out = new Set<string>();
  for (const r of roles) {
    for (const p of table.get(r as RoleCode) ?? []) out.add(p);
  }
  return out;
}

export function requirePermission(actor: { permissions: string[] }, permission: string): void {
  if (!actor.permissions.includes(permission)) {
    throw new ForbiddenException(`Missing permission: ${permission}`);
  }
}

export function requireRole(actor: { roles: string[] }, role: RoleCode): void {
  if (!actor.roles.includes(role)) {
    throw new ForbiddenException(`This step needs the ${role.replace('_', ' ')} role`);
  }
}
