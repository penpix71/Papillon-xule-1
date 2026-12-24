import { findClash, findPeriodOverlap, normalizeRoom, overlaps, SlotLike } from './timetable.clash';

const P1 = { startTime: '08:00', endTime: '08:40' };
const P2 = { startTime: '08:40', endTime: '09:20' };
const P1_LATE = { startTime: '08:30', endTime: '09:10' };

const base = (over: Partial<SlotLike>): SlotLike => ({ id: 'a', weekday: 1, classId: 'S3A', teacherId: 'T1', room: 'Lab 2', ...over });

describe('timetable clash rules', () => {
  it('touching periods do not overlap', () => {
    expect(overlaps(P1, P2)).toBe(false);
    expect(overlaps(P1, P1_LATE)).toBe(true);
  });

  it('refuses the same teacher in an overlapping period, and names the teacher clash first', () => {
    const other = base({ id: 'b', classId: 'S1A', room: 'Room 3' });
    const clash = findClash(base({ id: 'new', classId: 'S2A', room: 'Room 9' }), P1_LATE, [{ slot: other, time: P1 }]);
    expect(clash?.kind).toBe('teacher');
  });

  it('refuses the same class at the same time', () => {
    const other = base({ id: 'b', teacherId: 'T2', room: 'Room 3' });
    const clash = findClash(base({ id: 'new', teacherId: 'T9', room: 'Room 9' }), P1, [{ slot: other, time: P1 }]);
    expect(clash?.kind).toBe('class');
  });

  it('refuses the same room, ignoring case and spacing', () => {
    expect(normalizeRoom('  LAB   2 ')).toBe('lab 2');
    const other = base({ id: 'b', classId: 'S1A', teacherId: 'T2', room: 'lab 2' });
    const clash = findClash(base({ id: 'new', classId: 'S2A', teacherId: 'T9', room: '  LAB  2' }), P1, [{ slot: other, time: P1 }]);
    expect(clash?.kind).toBe('room');
  });

  it('allows the same teacher on another weekday or in a non-overlapping period', () => {
    const other = base({ id: 'b', weekday: 2, classId: 'S1A', room: 'Room 3' });
    expect(findClash(base({ id: 'new', classId: 'S2A', room: 'Room 9' }), P1, [{ slot: other, time: P1 }])).toBeNull();
    const sameDay = base({ id: 'c', classId: 'S1A', room: 'Room 3' });
    expect(findClash(base({ id: 'new', classId: 'S2A', room: 'Room 9' }), P2, [{ slot: sameDay, time: P1 }])).toBeNull();
  });

  it('never clashes on the slot itself, or on a missing teacher or room', () => {
    const self = base({ id: 'same' });
    expect(findClash(base({ id: 'same' }), P1, [{ slot: self, time: P1 }])).toBeNull();
    const noTeacher = base({ id: 'x', teacherId: null, room: null, classId: 'S9' });
    expect(findClash(base({ id: 'new', teacherId: null, room: '', classId: 'S8' }), P1, [{ slot: noTeacher, time: P1 }])).toBeNull();
  });

  it('refuses two periods that overlap on the same weekday', () => {
    const existing = [{ id: 'p1', weekday: 1, ...P1 }];
    expect(findPeriodOverlap({ weekday: 1, ...P1_LATE }, existing)?.id).toBe('p1');
    expect(findPeriodOverlap({ id: 'p1', weekday: 1, ...P1 }, existing)).toBeNull();
    expect(findPeriodOverlap({ weekday: 2, ...P1 }, existing)).toBeNull();
  });
});
