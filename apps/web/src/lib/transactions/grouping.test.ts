import { describe, it, expect } from 'vitest';
import { DEFAULT_GROUP_BY, GROUP_BY_OPTIONS, groupTransactions, isGroupBy } from './grouping';

type T = { id: string; date: string; amount: number; bankAccountId: string | null; bankAccount: { bankName: string } | null; transfer?: boolean; recurring?: boolean };
const DATES: Record<string, string> = { '1': '2026-03-05', '2': '2026-03-05', '3': '2026-03-04', '4': '2026-03-01', '5': '2026-03-04', '9': '2026-03-09' };
const tx = (id: string, amount: number, bank: string | null, extra: Partial<T> = {}): T =>
  ({ id, date: DATES[id], amount, bankAccountId: bank, bankAccount: bank ? { bankName: bank === 'b1' ? 'Chase' : 'Bank of America' } : null, ...extra });
const rules = { isNonSpending: (t: T) => !!t.transfer, isRecurring: (t: T) => !!t.recurring };
const rows = [
  tx('1', -10, 'b1', { recurring: true }),
  tx('2', 500, 'b2'),
  tx('3', -20, 'b2'),
  tx('4', -100, 'b1', { transfer: true }),
  tx('5', -5, null),
];

describe('groupTransactions', () => {
  it('defaults to Day, the first option', () => {
    expect(DEFAULT_GROUP_BY).toBe('day');
    expect(GROUP_BY_OPTIONS[0]).toEqual({ value: 'day', label: 'Day' });
    expect(isGroupBy('day') && isGroupBy('bank') && isGroupBy('flow') && isGroupBy('recurring')).toBe(true);
    expect(isGroupBy('week') || isGroupBy(null) || isGroupBy(undefined)).toBe(false);
  });
  it('groups by day in the order the rows arrive, one group per date', () => {
    const g = groupTransactions(rows, 'day', rules);
    expect(g.map((x) => [x.id, x.kind, x.label, x.txs.map((t) => t.id)])).toEqual([
      ['day:2026-03-05', 'day', '2026-03-05', ['1', '2']],
      ['day:2026-03-04', 'day', '2026-03-04', ['3', '5']],
      ['day:2026-03-01', 'day', '2026-03-01', ['4']],
    ]);
    /* Oldest-first rows give oldest-first days: the sort decides, the grouping follows. */
    const asc = groupTransactions([...rows].sort((a, b) => a.date.localeCompare(b.date)), 'day', rules);
    expect(asc.map((x) => x.label)).toEqual(['2026-03-01', '2026-03-04', '2026-03-05']);
    expect(groupTransactions([], 'day', rules)).toEqual([]);
  });
  it('groups by bank, sorted by bank name, keeping row order', () => {
    const g = groupTransactions(rows, 'bank', rules);
    expect(g.map((x) => x.label)).toEqual(['Bank of America', 'Chase', 'Unknown bank']);
    expect(g[1].txs.map((t) => t.id)).toEqual(['1', '4']);
  });
  it('groups by income / expenses, keeping transfers apart', () => {
    const g = groupTransactions(rows, 'flow', rules);
    expect(g.map((x) => [x.kind, x.txs.map((t) => t.id)])).toEqual([
      ['income', ['2']], ['expense', ['1', '3', '5']], ['other', ['4']],
    ]);
  });
  it('groups by recurring vs one-time and drops empty groups', () => {
    const g = groupTransactions(rows, 'recurring', rules);
    expect(g.map((x) => [x.kind, x.txs.length])).toEqual([['recurring', 1], ['one-time', 4]]);
    expect(groupTransactions([tx('9', -1, 'b1')], 'recurring', rules).map((x) => x.kind)).toEqual(['one-time']);
  });
  it('uses ids that cannot collide across modes', () => {
    const ids = [...groupTransactions(rows, 'day', rules), ...groupTransactions(rows, 'flow', rules), ...groupTransactions(rows, 'recurring', rules)].map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
