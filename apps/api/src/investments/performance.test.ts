import { describe, it, expect } from 'vitest';
import { ActivityRow, classifyActivity, computePerformance, mergePerformance } from './performance';

function row(over: Partial<ActivityRow>): ActivityRow {
  return { date: '2026-10-01', amount: 0, type: null, subtype: null, symbol: null, securityName: null, quantity: null, price: null, fees: null, name: '', ...over };
}
const buy  = (date: string, symbol: string, qty: number, price: number, fees = 0) =>
  row({ date, type: 'buy', subtype: 'buy', symbol, quantity: qty, price, fees, amount: -(qty * price + fees), securityName: `${symbol} Inc` });
const sell = (date: string, symbol: string, qty: number, price: number, fees = 0) =>
  row({ date, type: 'sell', subtype: 'sell', symbol, quantity: -qty, price, fees, amount: qty * price - fees });
const cash = (date: string, subtype: string, amount: number) => row({ date, type: 'cash', subtype, amount });

describe('classifyActivity', () => {
  it('reads Plaid types and subtypes', () => {
    expect(classifyActivity({ type: 'buy', subtype: 'buy to cover', quantity: 1, symbol: 'X' })).toBe('trade');
    expect(classifyActivity({ type: 'sell', subtype: 'sell short', quantity: -1, symbol: 'X' })).toBe('trade');
    expect(classifyActivity({ type: 'cash', subtype: 'deposit', quantity: null, symbol: null })).toBe('contribution');
    expect(classifyActivity({ type: 'cash', subtype: 'contribution', quantity: null, symbol: null })).toBe('contribution');
    expect(classifyActivity({ type: 'cash', subtype: 'withdrawal', quantity: null, symbol: null })).toBe('withdrawal');
    expect(classifyActivity({ type: 'cash', subtype: 'qualified dividend', quantity: null, symbol: 'VTI' })).toBe('income');
    expect(classifyActivity({ type: 'cash', subtype: 'interest', quantity: null, symbol: null })).toBe('income');
    expect(classifyActivity({ type: 'cash', subtype: 'long-term capital gain', quantity: null, symbol: null })).toBe('income');
    expect(classifyActivity({ type: 'cash', subtype: 'management fee', quantity: null, symbol: null })).toBe('fee');
    expect(classifyActivity({ type: 'cash', subtype: 'tax withheld', quantity: null, symbol: null })).toBe('fee');
    expect(classifyActivity({ type: 'fee', subtype: 'account fee', quantity: null, symbol: null })).toBe('fee');
    expect(classifyActivity({ type: 'transfer', subtype: 'transfer', quantity: 10, symbol: 'VTI' })).toBe('security_transfer');
    expect(classifyActivity({ type: 'transfer', subtype: 'transfer', quantity: null, symbol: null })).toBe('contribution');
    expect(classifyActivity({ type: null, subtype: null, quantity: null, symbol: null })).toBe('other');
  });

  it('a transfer with no direction in its subtype takes it from the sign of the amount', () => {
    expect(classifyActivity({ type: 'transfer', subtype: 'transfer', quantity: null, symbol: null, amount: 500 })).toBe('contribution');
    expect(classifyActivity({ type: 'transfer', subtype: 'transfer', quantity: null, symbol: null, amount: -900 })).toBe('withdrawal');
    // Plaid tags a cash transfer with the currency as its "security"; that is still cash.
    expect(classifyActivity({ type: 'transfer', subtype: 'transfer', quantity: null, symbol: 'CUR:USD', amount: -900 })).toBe('withdrawal');
    expect(classifyActivity({ type: 'transfer', subtype: 'withdrawal', quantity: null, symbol: null, amount: 900 })).toBe('withdrawal');
  });

  it('a split is its own kind, and a cash deposit that names a security is cash in lieu', () => {
    expect(classifyActivity({ type: 'transfer', subtype: 'split', quantity: 32, symbol: 'SOXS' })).toBe('split');
    expect(classifyActivity({ type: 'transfer', subtype: 'split', quantity: -657, symbol: 'Direxion Semiconductor Bear 3X E' })).toBe('split');
    expect(classifyActivity({ type: 'cash', subtype: 'deposit', quantity: null, symbol: 'SOXS', amount: 35.39 })).toBe('cash_in_lieu');
    expect(classifyActivity({ type: 'cash', subtype: 'deposit', quantity: null, symbol: 'CUR:USD', amount: 500 })).toBe('contribution');
  });
});

describe('computePerformance', () => {
  it('is all zeros on an empty account', () => {
    const p = computePerformance([]);
    expect(p).toMatchObject({ rows: 0, from: null, to: null, realizedPnl: 0, netResult: 0, bySymbol: [], byMonth: [], openPositions: [], recentClosed: [] });
    expect(p.trades).toMatchObject({ total: 0, closed: 0, winRate: null, profitFactor: null, largestWin: null });
  });

  it('a long round trip: FIFO cost, fees on both legs, win recorded', () => {
    const p = computePerformance([
      buy('2026-10-01', 'VTI', 10, 240, 1),
      sell('2026-10-20', 'VTI', 10, 250, 1),
    ]);
    // cost per unit 240.10 (fee baked in), proceeds 250 × 10 − 1 closing fee
    expect(p.realizedPnl).toBe(98);
    expect(p.trades).toMatchObject({ total: 2, closed: 1, wins: 1, losses: 0, winRate: 100, avgWin: 98, avgLoss: null, profitFactor: null });
    expect(p.recentClosed[0]).toEqual({ date: '2026-10-20', opened: '2026-10-01', symbol: 'VTI', side: 'long', quantity: 10, entry: 240.1, exit: 250, fees: 1, pnl: 98 });
    expect(p.closedTrades).toEqual(p.recentClosed);
    expect(p.openPositions).toEqual([]);
    expect(p.bySymbol).toEqual([{ symbol: 'VTI', name: 'VTI Inc', realized: 98, closedTrades: 1, wins: 1, openQuantity: 0, avgCost: null, costBasis: 0, unknownBasis: false }]);
    expect(p.unknownBasisProceeds).toBe(0);
    expect(p.byMonth).toEqual([{ month: '2026-10', realized: 98, income: 0, fees: 0, closedTrades: 1 }]);
    expect([p.from, p.to]).toEqual(['2026-10-01', '2026-10-20']);
  });

  it('matches partial sells against the oldest lot first and leaves the rest open', () => {
    const p = computePerformance([
      buy('2026-09-01', 'SOFI', 10, 10),
      buy('2026-09-10', 'SOFI', 10, 20),
      sell('2026-10-05', 'SOFI', 15, 30),
    ]);
    // 10 @ 10 → +200, 5 @ 20 → +50
    expect(p.realizedPnl).toBe(250);
    expect(p.openPositions).toEqual([{ symbol: 'SOFI', name: 'SOFI Inc', side: 'long', quantity: 5, avgCost: 20, costBasis: 100, since: '2026-09-10' }]);
    expect(p.bySymbol[0]).toMatchObject({ openQuantity: 5, avgCost: 20, costBasis: 100 });
    expect(p.recentClosed[0]).toMatchObject({ quantity: 15, entry: cents(200 / 15), exit: 30, pnl: 250 });
  });

  it('a short sale opens a short lot and buying to cover realizes against it', () => {
    const p = computePerformance([
      row({ date: '2026-10-29', type: 'sell', subtype: 'sell short', symbol: 'SOFI', quantity: -10, price: 16.86, amount: 168.6, fees: 0.05 }),
      row({ date: '2026-11-02', type: 'buy', subtype: 'buy to cover', symbol: 'SOFI', quantity: 10, price: 15, amount: -150 }),
    ]);
    // short credit 16.86 − 0.005 fees/unit = 16.855; cover at 15 → (16.855 − 15) × 10 = 18.55
    expect(p.realizedPnl).toBe(18.55);
    expect(p.recentClosed[0]).toMatchObject({ side: 'short', quantity: 10, exit: 15, pnl: 18.55 });
    expect(p.openPositions).toEqual([]);
  });

  it('a short sale beyond the long position flips it into a short', () => {
    const p = computePerformance([
      buy('2026-10-01', 'TQQQ', 5, 70),
      row({ date: '2026-10-02', type: 'sell', subtype: 'sell short', symbol: 'TQQQ', quantity: -8, price: 72, amount: 576, securityName: 'TQQQ Inc' }),
    ]);
    expect(p.realizedPnl).toBe(10);
    expect(p.openPositions).toEqual([{ symbol: 'TQQQ', name: 'TQQQ Inc', side: 'short', quantity: 3, avgCost: 72, costBasis: 216, since: '2026-10-02' }]);
    expect(p.unknownBasisProceeds).toBe(0);
    expect(p.unknownBasisSymbols).toEqual([]);
  });

  it('a plain sell with no purchase in the history is sold with unknown cost, never a phantom short', () => {
    /* Cofre's history opened on "sell 4 SOXL"; the buys that follow must open real
       lots instead of covering a short the user never had. */
    const p = computePerformance([
      sell('2025-12-01', 'SOXL', 4, 40),
      buy('2025-12-10', 'SOXL', 10, 30),
      sell('2025-12-20', 'SOXL', 10, 35),
    ]);
    expect(p.unknownBasisProceeds).toBe(160);
    expect(p.unknownBasisSymbols).toEqual(['SOXL']);
    expect(p.realizedPnl).toBe(50);
    expect(p.trades.closed).toBe(1);
    expect(p.trades.total).toBe(3);
    expect(p.openPositions).toEqual([]);
    expect(p.netResult).toBe(50);
  });

  it('a plain sell beyond the long position realizes the covered part and books the rest as unknown cost', () => {
    const p = computePerformance([buy('2026-10-01', 'TQQQ', 5, 70), sell('2026-10-02', 'TQQQ', 8, 72, 0.8)]);
    // 5 closed at (72 − 70) each minus 5/8 of the fee; the other 3 are proceeds (216) less their 3/8 of the fee
    expect(p.realizedPnl).toBe(9.5);
    expect(p.unknownBasisProceeds).toBe(215.7);
    expect(p.unknownBasisSymbols).toEqual(['TQQQ']);
    expect(p.openPositions).toEqual([]);
    expect(p.bySymbol[0]).toMatchObject({ symbol: 'TQQQ', unknownBasis: true });
  });

  it('counts cash activity by kind and nets the result', () => {
    const p = computePerformance([
      cash('2026-09-01', 'deposit', 5000),
      cash('2026-09-15', 'withdrawal', -1000),
      cash('2026-10-02', 'qualified dividend', 45.5),
      cash('2026-10-03', 'interest', 0.4),
      cash('2026-10-04', 'management fee', -12),
      row({ date: '2026-10-05', type: 'fee', subtype: 'account fee', amount: -3 }),
      buy('2026-10-10', 'VTI', 1, 100), sell('2026-10-11', 'VTI', 1, 90),
    ]);
    expect(p).toMatchObject({ contributions: 5000, withdrawals: 1000, netContributed: 4000, income: 45.9, fees: 15, realizedPnl: -10, netResult: 20.9 });
    expect(p.trades).toMatchObject({ closed: 1, wins: 0, losses: 1, winRate: 0, avgLoss: 10 });
    expect(p.byMonth).toEqual([
      { month: '2026-10', realized: -10, income: 45.9, fees: 15, closedTrades: 1 },
    ]);
    // Deposits and withdrawals are listed by date, newest first, as positive amounts.
    expect(p.cashFlows).toEqual([
      { date: '2026-09-15', kind: 'withdrawal', amount: 1000, name: '' },
      { date: '2026-09-01', kind: 'contribution', amount: 5000, name: '' },
    ]);
  });

  it('keeps the latest 20 cash movements', () => {
    const p = computePerformance(Array.from({ length: 25 }, (_, i) => cash(`2026-01-${String(i + 1).padStart(2, '0')}`, 'deposit', 100 + i)));
    expect(p.cashFlows).toHaveLength(20);
    expect(p.cashFlows[0]).toMatchObject({ date: '2026-01-25', amount: 124 });
    expect(p.contributions).toBe(25 * 100 + 300);
  });

  it('security transfers move lots without realizing, and splits reprice them', () => {
    const p = computePerformance([
      row({ date: '2026-09-01', type: 'transfer', subtype: 'transfer', symbol: 'AAPL', quantity: 10, price: 150, amount: 0 }),
      sell('2026-10-01', 'AAPL', 4, 200),
      row({ date: '2026-10-15', type: 'transfer', subtype: 'transfer', symbol: 'AAPL', quantity: -6, price: 210, amount: 0 }),
    ]);
    expect(p.realizedPnl).toBe(200);
    expect(p.trades.total).toBe(1);
    expect(p.openPositions).toEqual([]);
  });

  describe('splits', () => {
    const split = (date: string, symbol: string, qty: number) =>
      row({ date, type: 'transfer', subtype: 'split', symbol, quantity: qty, price: null, amount: 0, securityName: `${symbol} ETF` });

    it('a reverse split carries the cost onto the new shares, even when the old leg is filed under the CUSIP name', () => {
      const p = computePerformance([
        buy('2026-03-01', 'SOXS', 600, 2),
        buy('2026-03-04', 'SOXS', 57, 1.9),       // the day before the split (trade date)
        // Rows carry trade dates: a split is effective at the open, so it applies BEFORE
        // the day's trades — a share bought on the split day is already a post-split share.
        split('2026-03-05', 'SOXS', 32),
        split('2026-03-05', 'Direxion Semiconductor Bear 3X E', -657),
        buy('2026-03-05', 'SOXS', 1, 41.77),
        // the fractional share, paid out as cash the next day
        row({ date: '2026-03-06', type: 'cash', subtype: 'deposit', symbol: 'SOXS', amount: 35.39, price: 1 }),
        sell('2026-03-06', 'SOXS', 33, 42),
      ]);
      // cost 1200 + 108.30 = 1308.30 now sits on 32 shares, plus 41.77 on the post-split one; 33 × 42 = 1386
      expect(p.realizedPnl).toBe(35.93 + 35.39);
      expect(p.contributions).toBe(0);
      expect(p.unknownBasisProceeds).toBe(0);
      expect(p.unknownBasisSymbols).toEqual([]);
      expect(p.openPositions).toEqual([]);
      expect(p.trades.closed).toBe(1);
      expect(p.closedTrades[0]).toMatchObject({ symbol: 'SOXS', quantity: 33, opened: '2026-03-01', entry: 40.91, exit: 42, pnl: 35.93 });
      expect(p.byMonth).toEqual([{ month: '2026-03', realized: 71.32, income: 0, fees: 0, closedTrades: 1 }]);
    });

    it('a reverse split whose legs share the symbol scales every lot and keeps its date', () => {
      const p = computePerformance([
        buy('2026-07-01', 'SOXS', 200, 4),
        buy('2026-07-10', 'SOXS', 90, 4.5),
        split('2026-07-15', 'SOXS', 29),
        split('2026-07-15', 'SOXS', -290),
      ]);
      expect(p.openPositions).toEqual([
        { symbol: 'SOXS', name: 'SOXS Inc', side: 'long', quantity: 29, avgCost: 41.55, costBasis: 1205, since: '2026-07-01' },
      ]);
      const q = computePerformance([
        buy('2026-07-01', 'SOXS', 200, 4), buy('2026-07-10', 'SOXS', 90, 4.5),
        split('2026-07-15', 'SOXS', 29), split('2026-07-15', 'SOXS', -290),
        sell('2026-07-16', 'SOXS', 29, 42.58, 0.04),
      ]);
      expect(q.realizedPnl).toBe(29.78);
      expect(q.openPositions).toEqual([]);
      expect(q.unknownBasisSymbols).toEqual([]);
    });

    it('a forward split sent as one leg adds the shares at no extra cost', () => {
      const p = computePerformance([buy('2026-06-01', 'NVDA', 10, 1000), split('2026-06-10', 'NVDA', 90), sell('2026-06-20', 'NVDA', 50, 120)]);
      expect(p.realizedPnl).toBe(1000);
      expect(p.openPositions).toEqual([
        { symbol: 'NVDA', name: 'NVDA Inc', side: 'long', quantity: 50, avgCost: 100, costBasis: 5000, since: '2026-06-01' },
      ]);
    });

    it('a split with no lots in the history creates nothing, so a later sell is sold with unknown cost', () => {
      const p = computePerformance([
        split('2026-03-05', 'SOXS', 32), split('2026-03-05', 'Direxion Semiconductor Bear 3X E', -657),
        sell('2026-03-06', 'SOXS', 32, 42),
      ]);
      expect(p.realizedPnl).toBe(0);
      expect(p.unknownBasisProceeds).toBe(1344);
      expect(p.unknownBasisSymbols).toEqual(['SOXS']);
      expect(p.openPositions).toEqual([]);
    });
  });

  it('a transfer out with a directionless subtype is a withdrawal, not money added', () => {
    const p = computePerformance([
      row({ date: '2026-10-01', type: 'transfer', subtype: 'transfer', symbol: 'CUR:USD', amount: 11500, name: 'in' }),
      row({ date: '2026-10-26', type: 'transfer', subtype: 'transfer', symbol: 'CUR:USD', amount: -900, name: 'out' }),
    ]);
    expect(p).toMatchObject({ contributions: 11500, withdrawals: 900, netContributed: 10600 });
    expect(p.cashFlows[0]).toMatchObject({ date: '2026-10-26', kind: 'withdrawal', amount: 900 });
  });

  it('derives the price from the cash amount when Plaid sends none', () => {
    const p = computePerformance([
      row({ date: '2026-10-01', type: 'buy', subtype: 'buy', symbol: 'VOO', quantity: 2, price: 0, amount: -800 }),
      row({ date: '2026-10-02', type: 'sell', subtype: 'sell', symbol: 'VOO', quantity: -2, price: null, amount: 900 }),
    ]);
    expect(p.realizedPnl).toBe(100);
  });

  it('a trade without a symbol still counts its cash as realized', () => {
    const p = computePerformance([row({ date: '2026-10-01', type: 'sell', subtype: 'sell', amount: 12.34 })]);
    expect(p).toMatchObject({ realizedPnl: 12.34, trades: { total: 1, closed: 0 } });
  });

  it('ranks symbols by result, finds the largest win and loss, and computes the profit factor', () => {
    const p = computePerformance([
      buy('2026-10-01', 'A', 1, 10), sell('2026-10-02', 'A', 1, 40),   // +30
      buy('2026-10-03', 'B', 1, 10), sell('2026-10-04', 'B', 1, 5),    // −5
      buy('2026-10-05', 'C', 1, 10), sell('2026-10-06', 'C', 1, 0),    // −10
      buy('2026-10-07', 'A', 1, 10), sell('2026-10-08', 'A', 1, 12),   // +2
    ]);
    expect(p.bySymbol.map((s) => [s.symbol, s.realized, s.closedTrades, s.wins])).toEqual([['A', 32, 2, 2], ['C', -10, 1, 0], ['B', -5, 1, 0]]);
    expect(p.trades).toMatchObject({ closed: 4, wins: 2, losses: 2, winRate: 50, avgWin: 16, avgLoss: 7.5, profitFactor: 2.13 });
    expect(p.trades.largestWin).toMatchObject({ symbol: 'A', pnl: 30 });
    expect(p.trades.largestLoss).toMatchObject({ symbol: 'C', pnl: -10 });
    expect(p.recentClosed.map((t) => t.date)).toEqual(['2026-10-08', '2026-10-06', '2026-10-04', '2026-10-02']);
  });

  it('a same-day buy and sell is a long round trip whichever order Plaid sends them in', () => {
    const p = computePerformance([sell('2026-10-03', 'MNQ', 2, 120, 1.2), buy('2026-10-03', 'MNQ', 2, 100, 1.2)]);
    expect(p.recentClosed[0]).toMatchObject({ side: 'long', quantity: 2, pnl: 37.6 });
    expect(p.openPositions).toEqual([]);
  });

  it('does not depend on input order', () => {
    const rows = [sell('2026-10-20', 'VTI', 10, 250), buy('2026-10-01', 'VTI', 10, 240)];
    expect(computePerformance(rows).realizedPnl).toBe(100);
    expect(computePerformance([...rows].reverse()).realizedPnl).toBe(100);
  });
});

function cents(n: number) { return Math.round(n * 100) / 100; }

describe('mergePerformance', () => {
  const schwab = computePerformance([
    buy('2026-08-05', 'VTI', 6, 250), sell('2026-08-20', 'VTI', 6, 260),   // +60
    buy('2026-10-12', 'VTI', 10, 240.12),                                   // open 10
    cash('2026-09-01', 'deposit', 5000), cash('2026-10-15', 'dividend', 45.5),
  ]);
  const futures = computePerformance([
    buy('2026-09-03', 'MNQ', 2, 100, 1), sell('2026-09-03', 'MNQ', 2, 90, 1),   // −22
    buy('2026-09-10', 'MNQ', 1, 100), sell('2026-09-10', 'MNQ', 1, 130),        // +30
    buy('2026-10-01', 'VTI', 1, 200),                                           // open 1 (same symbol, other account)
    row({ date: '2026-09-30', type: 'fee', subtype: 'account fee', amount: -2.5 }),
    cash('2026-09-01', 'deposit', 1000), cash('2026-09-20', 'withdrawal', -300),
  ]);
  const merged = mergePerformance([{ label: 'Schwab', summary: schwab }, { label: 'Futures', summary: futures }]);

  it('sums the unknown-cost proceeds and unions the symbols', () => {
    const a = computePerformance([sell('2026-08-01', 'ES', 1, 50)]);
    const b = computePerformance([sell('2026-08-01', 'ES', 2, 50), sell('2026-08-02', 'AMD', 1, 500)]);
    const m = mergePerformance([{ label: 'A', summary: a }, { label: 'B', summary: b }]);
    expect(m.unknownBasisProceeds).toBe(650);
    expect(m.unknownBasisSymbols).toEqual(['AMD', 'ES']);
    expect(m.bySymbol.find((s) => s.symbol === 'ES')).toMatchObject({ unknownBasis: true });
    expect(merged.unknownBasisProceeds).toBe(0);
  });

  it('adds the totals and re-derives the trade statistics from gross sums', () => {
    expect(merged).toMatchObject({ rows: 13, from: '2026-08-05', to: '2026-10-15', realizedPnl: 68, income: 45.5, fees: 2.5, contributions: 6000, withdrawals: 300, netContributed: 5700, netResult: 111 });
    expect(merged.trades).toMatchObject({ total: 8, closed: 3, wins: 2, losses: 1, winRate: 66.7, avgWin: 45, avgLoss: 22, profitFactor: 4.09, grossWin: 90, grossLoss: 22 });
    expect(merged.trades.largestWin).toMatchObject({ symbol: 'VTI', pnl: 60, account: 'Schwab' });
    expect(merged.trades.largestLoss).toMatchObject({ symbol: 'MNQ', pnl: -22, account: 'Futures' });
  });

  it('merges symbols and months across accounts and labels positions and trades', () => {
    expect(merged.bySymbol.map((s) => [s.symbol, s.realized, s.closedTrades, s.openQuantity, s.costBasis])).toEqual([
      ['VTI', 60, 1, 11, 2601.2],
      ['MNQ', 8, 2, 0, 0],
    ]);
    expect(merged.bySymbol[0].avgCost).toBe(cents(2601.2 / 11));
    expect(merged.byMonth).toEqual([
      { month: '2026-08', realized: 60, income: 0, fees: 0, closedTrades: 1 },
      { month: '2026-09', realized: 8, income: 0, fees: 2.5, closedTrades: 2 },
      { month: '2026-10', realized: 0, income: 45.5, fees: 0, closedTrades: 0 },
    ]);
    expect(merged.openPositions.map((p) => [p.symbol, p.account, p.quantity])).toEqual([['VTI', 'Schwab', 10], ['VTI', 'Futures', 1]]);
    expect(merged.recentClosed.map((t) => [t.date, t.account])).toEqual([['2026-09-10', 'Futures'], ['2026-09-03', 'Futures'], ['2026-08-20', 'Schwab']]);
    // every closed trade, oldest first, labelled with its account
    expect(merged.closedTrades.map((t) => [t.date, t.account])).toEqual([['2026-08-20', 'Schwab'], ['2026-09-03', 'Futures'], ['2026-09-10', 'Futures']]);
    expect(merged.cashFlows.map((f) => [f.date, f.kind, f.amount, f.account])).toEqual([
      ['2026-09-20', 'withdrawal', 300, 'Futures'],
      ['2026-09-01', 'contribution', 5000, 'Schwab'],
      ['2026-09-01', 'contribution', 1000, 'Futures'],
    ]);
  });

  it('a single part merges to itself', () => {
    const one = mergePerformance([{ label: 'Schwab', summary: schwab }]);
    expect({ ...one, openPositions: [], recentClosed: [], closedTrades: [], cashFlows: [], trades: { ...one.trades, largestWin: null, largestLoss: null } })
      .toEqual({ ...schwab, openPositions: [], recentClosed: [], closedTrades: [], cashFlows: [], trades: { ...schwab.trades, largestWin: null, largestLoss: null } });
  });

  it('merges nothing into an empty summary', () => {
    expect(mergePerformance([])).toMatchObject({ rows: 0, from: null, to: null, realizedPnl: 0, trades: { closed: 0, winRate: null } });
  });
});
