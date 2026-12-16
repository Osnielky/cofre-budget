/* Months of spending and payments on one card plus its daily balance snapshots — the
   data behind the chart on /cards. Pure bucketing; the service feeds it the rows. */

export interface CardMonth { month: string; spent: number; paid: number; count: number }

export interface CardActivity {
  accountId: string;
  /** First day of the oldest month → today. */
  from: string;
  to: string;
  /** Oldest first, one per calendar month, zero-filled. */
  months: CardMonth[];
  /** Daily snapshots inside [from, to], ascending; empty when the history has none. */
  balances: { date: string; balance: number }[];
  /** Credit cards: for the utilization band on the chart. */
  creditLimit: number | null;
}

export const MAX_ACTIVITY_MONTHS = 24;

const pad = (n: number) => String(n).padStart(2, '0');

/** Every YYYY-MM from `from`'s month through `to`'s month. */
export function monthKeys(from: string, to: string): string[] {
  const keys: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  const endY = +to.slice(0, 4);
  const endM = +to.slice(5, 7);
  while (y < endY || (y === endY && m <= endM)) {
    keys.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return keys;
}

/** `months` calendar months ending today: the 1st of the month `months − 1` months back → today. */
export function rangeFor(today: string, months: number): { from: string; to: string } {
  const n = Math.min(Math.max(Math.round(months) || 1, 1), MAX_ACTIVITY_MONTHS);
  let y = +today.slice(0, 4);
  let m = +today.slice(5, 7) - (n - 1);
  while (m < 1) { m += 12; y -= 1; }
  return { from: `${y}-${pad(m)}-01`, to: today };
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Charges (negative amounts) are `spent`, money in (positive) is `paid`; same signs for
 *  checking (outflow / inflow). Every key is present, zero-filled. */
export function bucketMonths(rows: { date: string; amount: number }[], keys: string[], _kind: 'credit' | 'checking'): CardMonth[] {
  const byKey = new Map<string, CardMonth>(keys.map((k) => [k, { month: k, spent: 0, paid: 0, count: 0 }]));
  for (const r of rows) {
    const b = byKey.get(r.date.slice(0, 7));
    if (!b) continue;
    const amount = Number(r.amount);
    if (amount < 0) b.spent += -amount;
    else if (amount > 0) b.paid += amount;
    b.count += 1;
  }
  return keys.map((k) => { const b = byKey.get(k)!; return { ...b, spent: cents(b.spent), paid: cents(b.paid) }; });
}
