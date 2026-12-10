import { describe, expect, it } from 'vitest';
import { allocationSlices, accountStatusLine, kpiTiles, refreshableItems, type AccountHoldings, type HoldingRow } from './holdings';

const row = (over: Partial<HoldingRow>): HoldingRow => ({ symbol: 'X', name: null, type: null, quantity: 1, price: 1, priceAsOf: null, value: 1, costBasis: 1, costSource: 'broker', unrealized: 0, unrealizedPct: 0, weight: 0, ...over });
const acct = (over: Partial<AccountHoldings>): AccountHoldings => ({
  account: { id: 'a', bankName: 'Charles Schwab', accountName: 'Individual', accountType: 'investment', plaidItemId: 'item-1' },
  meta: { kind: 'broker', status: 'active', provider: 'plaid' },
  status: 'live', cash: 0, positions: [], asOf: '2026-12-08T15:00:00.000Z', lastSync: '2026-12-08T14:00:00.000Z',
  totals: { value: 0, invested: 0, costBasis: 0, unrealized: null, unrealizedPct: null, cash: 0, positions: 0, priced: 0, unknownCost: 0 },
  ...over,
});

describe('allocationSlices', () => {
  it('keeps the largest positions, folds the rest into Other and adds cash as its own slice', () => {
    const rows = [1000, 800, 600, 400, 200, 100, 50, 25].map((v, i) => row({ symbol: `S${i}`, value: v, weight: v / 40 }));
    const slices = allocationSlices(rows, 825, 6);
    expect(slices.map((s) => s.label)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'Other', 'Cash']);
    expect(slices.find((s) => s.label === 'Other')).toMatchObject({ value: 75, count: 2 });
    expect(slices.find((s) => s.label === 'Cash')).toMatchObject({ value: 825 });
    expect(slices.reduce((s, x) => s + x.pct, 0)).toBeCloseTo(100, 0);
  });

  it('weights by cost basis when nothing is priced and skips cash', () => {
    const rows = [row({ symbol: 'A', value: null, price: null, costBasis: 300 }), row({ symbol: 'B', value: null, price: null, costBasis: 100 })];
    const slices = allocationSlices(rows, null, 6);
    expect(slices.map((s) => [s.label, s.pct])).toEqual([['A', 75], ['B', 25]]);
  });

  it('is empty with nothing held', () => {
    expect(allocationSlices([], 0, 6)).toEqual([]);
  });
});

describe('accountStatusLine', () => {
  const now = new Date('2026-12-08T16:00:00.000Z');
  it('says when a connected account last synced and when prices are from', () => {
    expect(accountStatusLine(acct({}), now)).toEqual({ kind: 'live', text: 'Connected · synced 2h ago · prices 1h ago' });
  });
  it('tells a manual account to update its balance in Settings', () => {
    expect(accountStatusLine(acct({ status: 'at_cost', reason: 'manual', asOf: null, lastSync: null, meta: { kind: 'broker', status: 'active', provider: 'manual' }, account: { id: 'm', bankName: 'Apex', accountName: 'NQ', accountType: 'investment', plaidItemId: null } }), now))
      .toEqual({ kind: 'manual', text: 'Manual · positions at cost · balance from Settings' });
  });
  it('explains why a connected account has no live prices', () => {
    expect(accountStatusLine(acct({ status: 'at_cost', reason: 'not_consented', asOf: null }), now).text).toBe('Connected · synced 2h ago · enable investment activity in Settings for live prices');
    expect(accountStatusLine(acct({ status: 'at_cost', reason: 'error', asOf: null }), now).text).toBe('Connected · synced 2h ago · live prices unavailable right now, positions at cost');
  });
});

describe('refreshableItems', () => {
  it('lists each Plaid item once, in account order', () => {
    const list = [acct({}), acct({ account: { id: 'b', bankName: 'Charles Schwab', accountName: 'IRA', accountType: 'investment', plaidItemId: 'item-1' } }), acct({ account: { id: 'c', bankName: 'Fidelity', accountName: 'Brokerage', accountType: 'investment', plaidItemId: 'item-2' } }), acct({ account: { id: 'd', bankName: 'Apex', accountName: 'NQ', accountType: 'investment', plaidItemId: null } })];
    expect(refreshableItems(list)).toEqual(['item-1', 'item-2']);
  });
});

describe('kpiTiles', () => {
  const figures = { from: '2026-12-01', to: '2026-12-08', startValue: 40000, firstKnownDate: '2026-12-04', endValue: 40318, contributions: 500, withdrawals: 0, netDeposits: 500, gain: -182, realized: -1975.82, income: 5.67, fees: 0, unrealized: 1788.15, unknownBasisProceeds: 0 };
  it('leads with live unrealized P&L when the broker prices the positions', () => {
    const tiles = kpiTiles(figures, { value: 40318, invested: 39000, costBasis: 37000, unrealized: 2000, unrealizedPct: 5.41, cash: 1318, positions: 3, priced: 3, unknownCost: 0 }, 'live');
    expect(tiles.map((t) => [t.label, t.value])).toEqual([
      ['Unrealized P&L · today', '+$2,000.00'], ['Realized', '-$1,975.82'], ['Dividends & interest', '+$5.67'], ['Fees', '$0.00'], ['You added', '+$500.00'], ['Cash', '$1,318.00'],
    ]);
    expect(tiles[0]).toMatchObject({ sub: '+5.41% on $37,000.00 invested', tone: 'up' });
    expect(tiles[4].sub).toBe('$500.00 in · $0.00 out');
  });
  it('falls back to the period figure and says why when positions are at cost', () => {
    const tiles = kpiTiles(figures, { value: null, invested: null, costBasis: 37000, unrealized: null, unrealizedPct: null, cash: null, positions: 3, priced: 0, unknownCost: 0 }, 'at_cost');
    expect(tiles[0]).toMatchObject({ label: 'Unrealized', value: '+$1,788.15', sub: 'Still held · this period' });
    expect(tiles[5]).toMatchObject({ label: 'Invested', value: '$37,000.00', sub: 'Cost of the positions held' });
  });
  it('shows a dash with the reason when neither source knows', () => {
    const tiles = kpiTiles({ ...figures, unrealized: null, gain: null, startValue: null }, { value: null, invested: null, costBasis: 0, unrealized: null, unrealizedPct: null, cash: null, positions: 0, priced: 0, unknownCost: 0 }, 'at_cost');
    expect(tiles[0]).toMatchObject({ label: 'Unrealized', value: '—', sub: 'Needs prices or history' });
  });
});
