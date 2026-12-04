/** Calendar-day helpers. Streaks use the user's *local* day, formatted YYYY-MM-DD. */

export function toLocalDateString(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, days: number): string {
  const d = parseLocalDate(s);
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000);
}

/** Next streak value after activity on `today`, given the last active day. */
export function nextStreak(current: number, lastActive: string | null, today: string): number {
  if (!lastActive) return 1;
  const gap = daysBetween(lastActive, today);
  if (gap <= 0) return Math.max(current, 1);
  if (gap === 1) return current + 1;
  return 1;
}

/** Streak as it should be displayed today (a missed day breaks it). */
export function effectiveStreak(current: number, lastActive: string | null, today = toLocalDateString()): number {
  if (!lastActive) return 0;
  return daysBetween(lastActive, today) <= 1 ? current : 0;
}
