// Turns periods and slots into the day-by-day grid the page and the printed timetable both show.
// Pure functions: the service looks up the rows and the names, then calls these.

export const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface PeriodRow {
  id: string;
  weekday: number;
  name: string;
  startTime: string;
  endTime: string;
}

export interface SlotRow {
  id: string;
  termId: string;
  classId: string;
  learningAreaId: string;
  teacherId: string | null;
  room: string | null;
  weekday: number;
  periodId: string;
}

export interface NameMaps {
  classes: Map<string, string>;
  areas: Map<string, string>;
  teachers: Map<string, string>;
}

export interface GridCell {
  slotId: string;
  classId: string;
  className: string;
  learningAreaId: string;
  subject: string;
  teacherId: string | null;
  teacher: string;
  room: string;
}

export interface GridPeriod {
  periodId: string;
  name: string;
  startTime: string;
  endTime: string;
  cell: GridCell | null;
}

export interface GridDay {
  weekday: number;
  label: string;
  periods: GridPeriod[];
}

// Days with no periods are left out. Periods are in time order within the day.
export function buildDays(periods: PeriodRow[], slots: SlotRow[], names: NameMaps): GridDay[] {
  const byPeriod = new Map(slots.map((s) => [s.periodId, s]));
  const weekdays = [...new Set(periods.map((p) => p.weekday))].sort((a, b) => a - b);
  return weekdays.map((weekday) => ({
    weekday,
    label: DAY_NAMES[weekday] ?? `Day ${weekday}`,
    periods: periods
      .filter((p) => p.weekday === weekday)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((p) => {
        const s = byPeriod.get(p.id);
        return {
          periodId: p.id,
          name: p.name,
          startTime: p.startTime,
          endTime: p.endTime,
          cell: s ? cellOf(s, names) : null,
        };
      }),
  }));
}

function cellOf(s: SlotRow, names: NameMaps): GridCell {
  return {
    slotId: s.id,
    classId: s.classId,
    className: names.classes.get(s.classId) ?? '',
    learningAreaId: s.learningAreaId,
    subject: names.areas.get(s.learningAreaId) ?? '',
    teacherId: s.teacherId,
    teacher: s.teacherId ? names.teachers.get(s.teacherId) ?? '' : '',
    room: s.room ?? '',
  };
}

// The grid as plain lines, used for the printed timetable's text and for shares.
// scope 'class' shows the teacher on each line; scope 'teacher' shows the class.
export function gridToText(days: GridDay[], scope: 'class' | 'teacher'): string {
  const lines: string[] = [];
  for (const d of days) {
    lines.push(d.label);
    for (const p of d.periods) {
      const time = `${p.startTime}-${p.endTime}`;
      if (!p.cell) {
        lines.push(`  ${time} ${p.name}: free`);
        continue;
      }
      const who = scope === 'class' ? p.cell.teacher : p.cell.className;
      const room = p.cell.room ? `, room ${p.cell.room}` : '';
      lines.push(`  ${time} ${p.name}: ${p.cell.subject}${who ? ` (${who})` : ''}${room}`);
    }
  }
  return lines.join('\n');
}
