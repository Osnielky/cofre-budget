import { describe, expect, it } from 'vitest';
import { composeAccountHoldings, combineHoldings, type LivePosition } from './holdings';
import type { OpenPosition } from './performance';

const lot = (over: Partial<OpenPosition>): OpenPosition => ({ symbol: 'X', name: null, side: 'long', quantity: 1, avgCost: 1, costBasis: 1, since: '2026-01-01', ...over });
const live = (over: Partial<LivePosition>): LivePosition => ({ symbol: 'X', name: null, type: 'equity', quantity: 1, price: 1, priceAsOf: '2026-12-08', value: 1, costBasis: null, ...over });

describe('composeAccountHoldings', () => {
  it('prices every position live and fills a missing cost basis from the engine lots of the same symbol', () => {
    const out = composeAccountHoldings({
      live: { cash: 500, positions: [live({ symbol: 'SOXL', quantity: 100, price: 28.4, value: 2840, costBasis: 3100 }), live({ symbol: 'VTI', quantity: 10, price: 310.25, value: 3102.5, costBasis: null })] },
      engine: [lot({ symbol: 'VTI', quantity: 10, avgCost: 240.12, costBasis: 2401.2 }), lot({ symbol: 'GONE', costBasis: 99 })],
    });
    expect(out.status).toBe('live');
    expect(out.cash).toBe(500);
    expect(out.positions).toEqual([
      { symbol: 'SOXL', name: null, type: 'equity', quantity: 100, price: 28.4, priceAsOf: '2026-12-08', value: 2840, costBasis: 3100, costSource: 'broker', unrealized: -260, unrealizedPct: -8.39, weight: 44.08 },
      { symbol: 'VTI', name: null, type: 'equity', quantity: 10, price: 310.25, priceAsOf: '2026-12-08', value: 3102.5, costBasis: 2401.2, costSource: 'cofre', unrealized: 701.3, unrealizedPct: 29.21, weight: 48.16 },
    ]);
    expect(out.totals).toEqual({ value: 6442.5, invested: 5942.5, costBasis: 5501.2, unrealized: 441.3, unrealizedPct: 8.02, cash: 500, positions: 2, priced: 2, unknownCost: 0 });
  });

  it('leaves unrealized unknown when neither the broker nor the engine knows the cost', () => {
    const out = composeAccountHoldings({ live: { cash: 0, positions: [live({ symbol: 'ZZ', quantity: 3, price: 10, value: 30 })] }, engine: [] });
    expect(out.positions[0]).toMatchObject({ costBasis: null, costSource: null, unrealized: null, unrealizedPct: null });
    expect(out.totals).toMatchObject({ value: 30, costBasis: 0, unrealized: null, unrealizedPct: null, priced: 1, unknownCost: 1 });
  });

  it('falls back to the engine lots at cost when there is no live feed', () => {
    const out = composeAccountHoldings({ live: null, reason: 'manual', engine: [lot({ symbol: 'QQQ', name: 'Invesco QQQ', quantity: 5, avgCost: 400, costBasis: 2000 })] });
    expect(out.status).toBe('at_cost');
    expect(out.reason).toBe('manual');
    expect(out.cash).toBeNull();
    expect(out.positions).toEqual([{ symbol: 'QQQ', name: 'Invesco QQQ', type: null, quantity: 5, price: null, priceAsOf: null, value: null, costBasis: 2000, costSource: 'cofre', unrealized: null, unrealizedPct: null, weight: 100 }]);
    expect(out.totals).toEqual({ value: null, invested: null, costBasis: 2000, unrealized: null, unrealizedPct: null, cash: null, positions: 1, priced: 0, unknownCost: 0 });
  });

  it('keeps a short lot as a negative quantity so the UI can mark it', () => {
    const out = composeAccountHoldings({ live: null, reason: 'manual', engine: [lot({ symbol: 'TSLA', side: 'short', quantity: -2, avgCost: 250, costBasis: 500 })] });
    expect(out.positions[0]).toMatchObject({ symbol: 'TSLA', quantity: -2, costBasis: 500 });
  });
});

describe('combineHoldings', () => {
  it('adds the accounts up, weights every position by the combined value and labels rows with their account', () => {
    const a = composeAccountHoldings({ live: { cash: 100, positions: [live({ symbol: 'VTI', quantity: 1, price: 300, value: 300, costBasis: 250 })] }, engine: [] });
    const b = composeAccountHoldings({ live: { cash: 0, positions: [live({ symbol: 'VTI', quantity: 1, price: 300, value: 300, costBasis: 200 }), live({ symbol: 'BND', quantity: 2, price: 50, value: 100, costBasis: 100 })] }, engine: [] });
    const c = combineHoldings([{ label: 'Schwab', holdings: a }, { label: 'Fidelity', holdings: b }]);
    expect(c.totals).toEqual({ value: 800, invested: 700, costBasis: 550, unrealized: 150, unrealizedPct: 27.27, cash: 100, positions: 3, priced: 3, unknownCost: 0 });
    expect(c.positions.map((p) => [p.account, p.symbol, p.weight])).toEqual([['Schwab', 'VTI', 37.5], ['Fidelity', 'VTI', 37.5], ['Fidelity', 'BND', 12.5]]);
    expect(c.status).toBe('live');
  });

  it('is at cost as soon as one account has no live feed, and the weights are then by cost', () => {
    const a = composeAccountHoldings({ live: { cash: 0, positions: [live({ symbol: 'VTI', quantity: 1, price: 300, value: 300, costBasis: 100 })] }, engine: [] });
    const b = composeAccountHoldings({ live: null, reason: 'manual', engine: [lot({ symbol: 'QQQ', costBasis: 100 })] });
    const c = combineHoldings([{ label: 'A', holdings: a }, { label: 'B', holdings: b }]);
    expect(c.status).toBe('at_cost');
    expect(c.totals).toMatchObject({ value: null, costBasis: 200, unrealized: null, priced: 1 });
    expect(c.positions.map((p) => [p.symbol, p.weight])).toEqual([['VTI', 50], ['QQQ', 50]]);
  });
});
