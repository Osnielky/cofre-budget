/* Calendar periods a reward cap runs over. Dates are YYYY-MM-DD strings. */
import type { CapPeriod } from '../documents/document-types';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m1: number, d: number) => `${y}-${pad(m1)}-${pad(d)}`;
const lastDay = (y: number, m1: number) => new Date(Date.UTC(y, m1, 0)).getUTCDate();

function parts(day: string): { y: number; m: number; d: number } {
  const [y, m, d] = day.split('-').map(Number);
  return { y, m, d };
}

export interface PeriodBounds { start: string; end: string; resetsOn: string }

export function quarterOf(today: string): PeriodBounds {
  const { y, m } = parts(today);
  const q0 = Math.floor((m - 1) / 3) * 3 + 1;
  const endM = q0 + 2;
  const next = endM === 12 ? iso(y + 1, 1, 1) : iso(y, endM + 1, 1);
  return { start: iso(y, q0, 1), end: iso(y, endM, lastDay(y, endM)), resetsOn: next };
}

export function periodBounds(period: CapPeriod, today: string): PeriodBounds {
  const { y, m } = parts(today);
  if (period === 'quarter') return quarterOf(today);
  if (period === 'year') return { start: iso(y, 1, 1), end: iso(y, 12, 31), resetsOn: iso(y + 1, 1, 1) };
  const next = m === 12 ? iso(y + 1, 1, 1) : iso(y, m + 1, 1);
  return { start: iso(y, m, 1), end: iso(y, m, lastDay(y, m)), resetsOn: next };
}

export const PERIODS_PER_YEAR: Record<CapPeriod, number> = { month: 12, quarter: 4, year: 1 };

export function daysBetween(from: string, to: string): number {
  const a = parts(from); const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/** First day of the month after `day`. */
export function firstOfNextMonth(day: string): string {
  const { y, m } = parts(day);
  return m === 12 ? iso(y + 1, 1, 1) : iso(y, m + 1, 1);
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}
