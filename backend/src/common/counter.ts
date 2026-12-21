import { EntityManager } from 'typeorm';

// Atomic per-school counter. Used for admission numbers, invoice numbers, receipt numbers
// and expense numbers. The upsert locks the row, so two requests never get the same number.
export async function nextCounter(manager: EntityManager, schoolId: string, key: string): Promise<number> {
  const rows: { value: number }[] = await manager.query(
    `INSERT INTO school_counters (id, school_id, key, value, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 1, now(), now())
     ON CONFLICT (school_id, key)
     DO UPDATE SET value = school_counters.value + 1, updated_at = now()
     RETURNING value`,
    [schoolId, key],
  );
  return rows[0].value;
}

export function padNumber(n: number, width = 3): string {
  return String(n).padStart(width, '0');
}
