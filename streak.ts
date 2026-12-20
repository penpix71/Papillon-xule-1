export interface DayStatus {
  date: string;
  status: string;
}

// `history` is newest first and holds recorded days only.
// Counts the run of absences that starts at the newest day and stops at the first day that was not absent.
// `startDate` is the oldest day in that run. It identifies the streak, so one streak sends one alert.
export function absenceRun(history: DayStatus[]): { length: number; startDate: string | null } {
  let length = 0;
  let startDate: string | null = null;
  for (const day of history) {
    if (day.status !== 'absent') break;
    length += 1;
    startDate = day.date;
  }
  return { length, startDate };
}

// Two consecutive absent recorded days trigger the parent alert.
export const ABSENCE_ALERT_AFTER = 2;
