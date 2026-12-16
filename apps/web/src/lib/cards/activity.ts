/* Rows and captions for the card chart (CardActivityChart): one row per month with the
   spent / paid bars and the balance line's point — the last snapshot inside that month —
   plus the header totals and the one-line caption. Pure, tested. */
import type { CardActivity, CardMonth } from './types';
import { shortDay } from './terms';

export type ChartRow = { month: string; label: string; spent: number; paid: number; balance: number | null };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One row per month; balance = the last snapshot dated inside the month (today's for the current one), null where none. */
export function chartRows(a: CardActivity, _today: string): ChartRow[] {
  return a.months.map((m) => {
    let balance: number | null = null;
    for (const s of a.balances) {
      if (s.date.slice(0, 7) === m.month) balance = s.balance;
    }
    return { month: m.month, label: MONTHS[+m.month.slice(5, 7) - 1] ?? m.month, spent: m.spent, paid: m.paid, balance };
  });
}

export function activityTotals(months: CardMonth[]): { spent: number; paid: number; count: number } {
  const t = { spent: 0, paid: 0, count: 0 };
  for (const m of months) { t.spent += m.spent; t.paid += m.paid; t.count += m.count; }
  return { spent: Math.round(t.spent * 100) / 100, paid: Math.round(t.paid * 100) / 100, count: t.count };
}

/** The line under the chart header, or null when the line covers the whole range. */
export function activityCaption(a: CardActivity, _today: string): string | null {
  if (activityTotals(a.months).count === 0) return `No activity in the last ${a.months.length} months`;
  if (a.balances.length === 0) return 'No balance history yet';
  const first = a.balances[0].date;
  if (first > a.from) return `Balance history since ${shortDay(first)}`;
  return null;
}

/** The 30% utilization band on the chart's balance axis. */
export function utilizationMark(creditLimit: number | null): number | null {
  return creditLimit === null ? null : Math.round(creditLimit * 0.3 * 100) / 100;
}
