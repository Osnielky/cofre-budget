/** How the Transactions list is split into top-level, collapsible groups.
    `day` (the default since 2026-11-14) is the flat ledger: one group per calendar
    day, in the order the rows already have, with the day's totals in its header.
    Within every other group rows are still shown day by day. */
export type GroupBy = 'day' | 'bank' | 'flow' | 'recurring';

export const GROUP_BY_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'bank', label: 'Bank' },
  { value: 'flow', label: 'Income / Expenses' },
  { value: 'recurring', label: 'Recurring' },
];

export const DEFAULT_GROUP_BY: GroupBy = 'day';

export function isGroupBy(value: string | null | undefined): value is GroupBy {
  return GROUP_BY_OPTIONS.some((o) => o.value === value);
}

export type GroupKind = 'day' | 'bank' | 'income' | 'expense' | 'other' | 'recurring' | 'one-time';

export interface TxGroup<T> {
  id: string;        // stable collapse key, unique across group-by modes
  kind: GroupKind;
  /** A `day` group's label is the ISO date; the page formats it. */
  label: string;
  hint: string;
  txs: T[];
}

interface GroupableTx {
  date: string;
  amount: number | string;
  bankAccountId: string | null;
  bankAccount: { bankName: string } | null;
}

export interface GroupingRules<T> {
  /** Transfers and savings moves: neither income nor spending. */
  isNonSpending: (t: T) => boolean;
  /** Matches the list's "Recurring" filter. */
  isRecurring: (t: T) => boolean;
}

/** Splits already-filtered, already-sorted rows into groups, keeping row order. */
export function groupTransactions<T extends GroupableTx>(txs: T[], by: GroupBy, rules: GroupingRules<T>): TxGroup<T>[] {
  if (by === 'day') {
    const map = new Map<string, T[]>();
    for (const t of txs) {
      if (!map.has(t.date)) map.set(t.date, []);
      map.get(t.date)!.push(t);
    }
    return [...map.entries()].map(([date, list]) => ({ id: `day:${date}`, kind: 'day' as const, label: date, hint: '', txs: list }));
  }
  if (by === 'bank') {
    const map = new Map<string, T[]>();
    for (const t of txs) {
      const key = t.bankAccountId ?? 'unknown';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    return [...map.entries()]
      .map(([id, list]) => ({ id, kind: 'bank' as const, label: list[0]?.bankAccount?.bankName ?? 'Unknown bank', hint: '', txs: list }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  const buckets: TxGroup<T>[] = by === 'flow'
    ? [
        { id: 'flow:income', kind: 'income', label: 'Income', hint: 'Money coming in', txs: [] },
        { id: 'flow:expense', kind: 'expense', label: 'Expenses', hint: 'Money going out', txs: [] },
        { id: 'flow:other', kind: 'other', label: 'Transfers & savings', hint: 'Moves between your own accounts — not income or spending', txs: [] },
      ]
    : [
        { id: 'rec:recurring', kind: 'recurring', label: 'Recurring', hint: 'Charges that repeat month to month', txs: [] },
        { id: 'rec:one-time', kind: 'one-time', label: 'One-time', hint: 'Everything that doesn’t repeat', txs: [] },
      ];

  for (const t of txs) {
    let i: number;
    if (by === 'flow') i = rules.isNonSpending(t) ? 2 : Number(t.amount) >= 0 ? 0 : 1;
    else i = rules.isRecurring(t) ? 0 : 1;
    buckets[i].txs.push(t);
  }
  return buckets.filter((g) => g.txs.length > 0);
}
