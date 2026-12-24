// Pure clash rules for the timetable. No database here, so the rules can be unit tested.
// Two slots clash when they fall on the same weekday, their periods overlap in time, and they share a class,
// a teacher or a room. A slot with no teacher never clashes on the teacher. A blank room never clashes on the room.

export interface TimeRange {
  startTime: string;
  endTime: string;
}

export interface SlotLike {
  id: string;
  weekday: number;
  classId: string;
  teacherId: string | null;
  room: string | null;
}

export type ClashKind = 'teacher' | 'class' | 'room';

export interface Clash {
  kind: ClashKind;
  slot: SlotLike;
}

// "08:30" to minutes after midnight.
export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map((n) => Number(n));
  return h * 60 + m;
}

// Half-open intervals: a period that ends at 09:00 does not overlap one that starts at 09:00.
export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
}

// Rooms are typed by hand, so "Lab 2", "lab  2 " and "LAB 2" are the same room.
export function normalizeRoom(room: string | null | undefined): string {
  return (room ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// Returns the first slot that the candidate collides with, or null. Checks the teacher first, then the class, then the room.
export function findClash(candidate: SlotLike, candidateTime: TimeRange, others: { slot: SlotLike; time: TimeRange }[]): Clash | null {
  for (const kind of ['teacher', 'class', 'room'] as ClashKind[]) {
    for (const o of others) {
      if (o.slot.id === candidate.id) continue;
      if (o.slot.weekday !== candidate.weekday) continue;
      if (!overlaps(candidateTime, o.time)) continue;
      if (kind === 'teacher' && candidate.teacherId && o.slot.teacherId === candidate.teacherId) return { kind, slot: o.slot };
      if (kind === 'class' && o.slot.classId === candidate.classId) return { kind, slot: o.slot };
      if (kind === 'room') {
        const room = normalizeRoom(candidate.room);
        if (room && normalizeRoom(o.slot.room) === room) return { kind, slot: o.slot };
      }
    }
  }
  return null;
}

// Two periods on the same weekday may not overlap in time.
export function findPeriodOverlap<T extends { id: string; weekday: number } & TimeRange>(
  candidate: { id?: string; weekday: number } & TimeRange,
  others: T[],
): T | null {
  for (const o of others) {
    if (o.id === candidate.id) continue;
    if (o.weekday === candidate.weekday && overlaps(candidate, o)) return o;
  }
  return null;
}
