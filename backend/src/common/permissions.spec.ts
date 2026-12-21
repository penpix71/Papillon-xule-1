import { DEFAULT_GRANTS, DENIED, EDITABLE_PAGES, Perm, PermissionName, RESTRICTED, RoleCodes, resolveTable } from './permissions';

describe('permission catalog', () => {
  it('builds typed names from the page catalog', () => {
    expect(Perm.learners.view).toBe('learners.view');
    expect(Perm.fees.print).toBe('fees.print');
    expect(Perm.marks.lock).toBe('marks.lock');
  });

  it('gives every editable page at least one default editor', () => {
    for (const page of EDITABLE_PAGES) {
      const editors = RoleCodes.filter((r) => DEFAULT_GRANTS[r].includes(`${page}.edit` as PermissionName));
      expect(editors.length).toBeGreaterThan(0);
    }
  });

  it('keeps the separation-of-duties defaults', () => {
    const table = resolveTable([]);
    expect(table.get('bursar')!.has('marks.edit')).toBe(false);
    expect(table.get('teacher')!.has('fees.edit')).toBe(false);
    expect(table.get('dos')!.has('marks.reopen')).toBe(true);
    expect(table.get('hod')!.has('marks.reopen')).toBe(false);
  });
});

describe('resolveTable', () => {
  it('lets an admin grant an ordinary action to a role', () => {
    const table = resolveTable([{ roleCode: 'bursar', permission: 'learners.print', granted: true }]);
    expect(table.get('bursar')!.has('learners.print')).toBe(true);
  });

  it('lets an admin remove an action from a role, including the head', () => {
    const table = resolveTable([{ roleCode: 'head_teacher', permission: 'learners.edit', granted: false }]);
    expect(table.get('head_teacher')!.has('learners.edit')).toBe(false);
  });

  it('never lets a denied rule be overridden', () => {
    const table = resolveTable([{ roleCode: 'bursar', permission: 'marks.edit', granted: true }]);
    expect(table.get('bursar')!.has('marks.edit')).toBe(false);
  });

  it('keeps restricted actions with their listed roles only', () => {
    const table = resolveTable([{ roleCode: 'hod', permission: 'marks.lock', granted: true }]);
    expect(table.get('hod')!.has('marks.lock')).toBe(false);
    expect(table.get('dos')!.has('marks.lock')).toBe(true);
    expect(RESTRICTED['marks.lock']).toEqual(['dos', 'head_teacher']);
    expect(DENIED.bursar).toContain('marks.edit');
  });
});
