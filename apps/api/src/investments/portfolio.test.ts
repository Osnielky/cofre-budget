import { describe, expect, it } from 'vitest';
import { computePerformance, type ActivityRow } from './performance';
import { combinePortfolios, parsePortfolioPeriod, periodRange, portfolioFigures, valueAt, valueSeries, type Snapshot } from './portfolio';

const row = (p: Partial<ActivityRow> & { date: string; amount: number }): ActivityRow => ({
  type: null, subtype: null, symbol: null, securityName: null, quantity: null, price: null, fees: null, name: p.name ?? 'row', ...p,
});
const deposit = (date: string, amount: number) => row({ date, amount, type: 'cash', subtype: 'deposit', name: 'Deposit' });
const withdrawal = (date: string, amount: number) => row({ date, amount: -amount, type: 'cash', subtype: 'withdrawal', name: 'Withdrawal' });
const dividend = (date: string, amount: number) => row({ date, amount, type: 'cash', subtype: 'dividend', name: 'Dividend' });
const feeRow = (date: string, amount: number) => row({ date, amount: -amount, type: 'fee', subtype: 'miscellaneous fee', name: 'Fee' });
const buy = (date: string, symbol: string, qty: number, price: number) => row({ date, amount: -(qty * price), type: 'buy', subtype: 'buy', symbol, quantity: qty, price });
const sell = (date: string, symbol: string, qty: number, price: number) => row({ date, amount: qty * price, type: 'sell', subtype: 'sell', symbol, quantity: -qty, price });

const snaps = (pairs: [string, number][]): Snapshot[] => pairs.map(([date, balance]) => ({ date, balance }));

describe('periodRange', () => {
  it('month is the first of the month to today', () => {
    expect(periodRange('month', '2026-11-18')).toEqual({ from: '2026-11-01', to: '2026-11-18' });
  });
  it('ytd starts on January 1st', () => {
    expect(periodRange('ytd', '2026-11-18')).toEqual({ from: '2026-01-01', to: '2026-11-18' });
  });
  it('12m starts on the first day of the month eleven months back', () => {
    expect(periodRange('12m', '2026-11-18')).toEqual({ from: '2025-12-01', to: '2026-11-18' });
    expect(periodRange('12m', '2026-01-05')).toEqual({ from: '2025-02-01', to: '2026-01-05' });
  });
  it('all has no lower bound', () => {
    expect(periodRange('all', '2026-11-18')).toEqual({ from: null, to: '2026-11-18' });
  });
});

describe('valueAt', () => {
  const history = snaps([['2026-10-05', 100], ['2026-10-20', 120], ['2026-11-02', 90]]);
  it('is the last snapshot on or before the date', () => {
    expect(valueAt(history, '2026-10-20')).toBe(120);
    expect(valueAt(history, '2026-10-25')).toBe(120);
    expect(valueAt(history, '2026-12-01')).toBe(90);
  });
  it('is null before the first snapshot', () => {
    expect(valueAt(history, '2026-10-04')).toBeNull();
    expect(valueAt([], '2026-10-04')).toBeNull();
  });
});

describe('valueSeries', () => {
  it('gives one point per month end inside the range plus today, skipping months before history starts', () => {
    const history = snaps([['2026-09-10', 50], ['2026-10-03', 70], ['2026-11-15', 80]]);
    expect(valueSeries(history, '2026-08-01', '2026-11-18')).toEqual([
      { date: '2026-09-30', value: 50 },
      { date: '2026-10-31', value: 70 },
      { date: '2026-11-18', value: 80 },
    ]);
  });
  it('an open-ended range starts at the first snapshot', () => {
    const history = snaps([['2026-10-03', 70], ['2026-11-15', 80]]);
    expect(valueSeries(history, null, '2026-11-18')).toEqual([
      { date: '2026-10-31', value: 70 },
      { date: '2026-11-18', value: 80 },
    ]);
  });
  it('is empty without snapshots', () => {
    expect(valueSeries([], '2026-08-01', '2026-11-18')).toEqual([]);
  });
});

describe('portfolioFigures', () => {
  const rows = [
    deposit('2026-09-02', 1000),
    buy('2026-09-03', 'VTI', 4, 200),
    dividend('2026-09-28', 6),
    deposit('2026-10-01', 500),
    sell('2026-10-10', 'VTI', 2, 220),
    feeRow('2026-10-15', 1),
    withdrawal('2026-11-05', 100),
    dividend('2026-11-20', 4),
  ];
  const history = snaps([['2026-09-30', 1010], ['2026-10-31', 1560], ['2026-11-18', 1500]]);
  const perf = computePerformance(rows);

  it('a period with a known start value explains the change as deposits plus gain, and splits the gain', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: history, from: '2026-10-01', to: '2026-11-18', today: '2026-11-18' });
    expect(f.from).toBe('2026-10-01');
    expect(f.to).toBe('2026-11-18');
    // The start value is the last snapshot before the period: September 30.
    expect(f.startValue).toBe(1010);
    expect(f.endValue).toBe(1500);
    expect(f.contributions).toBe(500);
    expect(f.withdrawals).toBe(100);
    expect(f.netDeposits).toBe(400);
    // 1500 − 1010 − 400
    expect(f.gain).toBe(90);
    expect(f.realized).toBe(40);   // sold 2 @ 220 bought @ 200
    expect(f.income).toBe(4);      // only November's dividend is in the period
    expect(f.fees).toBe(1);
    // gain − realized − income + fees = 90 − 40 − 4 + 1
    expect(f.unrealized).toBe(47);
    expect(f.unknownBasisProceeds).toBe(0);
  });

  it('a period that starts before the first snapshot has no start value and no gain', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: history, from: '2026-01-01', to: '2026-11-18', today: '2026-11-18' });
    expect(f.startValue).toBeNull();
    expect(f.firstKnownDate).toBe('2026-09-30');
    expect(f.gain).toBeNull();
    expect(f.unrealized).toBeNull();
    expect(f.endValue).toBe(1500);
    expect(f.contributions).toBe(1500);
    expect(f.withdrawals).toBe(100);
    expect(f.realized).toBe(40);
    expect(f.income).toBe(10);
    expect(f.fees).toBe(1);
  });

  it('an account whose first snapshot falls on the period start treats that snapshot as the start value', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: snaps([['2026-10-01', 1200], ['2026-11-18', 1500]]), from: '2026-10-01', to: '2026-11-18', today: '2026-11-18' });
    expect(f.startValue).toBe(1200);
    expect(f.gain).toBe(1500 - 1200 - 400);
  });

  it('an open-ended period starts where the rows start and has no start value', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: history, from: null, to: '2026-11-18', today: '2026-11-18' });
    expect(f.from).toBe('2026-09-02');
    expect(f.startValue).toBeNull();
    expect(f.gain).toBeNull();
  });

  it('with no snapshot at all the end value is the live balance passed in', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-10-01', to: '2026-11-18', today: '2026-11-18', liveBalance: 1499.5 });
    expect(f.endValue).toBe(1499.5);
    expect(f.startValue).toBeNull();
    expect(f.firstKnownDate).toBeNull();
  });

  it('byMonth covers every month of the period, oldest first, with zeros where nothing happened', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: history, from: '2026-08-01', to: '2026-11-18', today: '2026-11-18' });
    expect(f.byMonth).toEqual([
      { month: '2026-08', in: 0, out: 0, income: 0, realized: 0, fees: 0 },
      { month: '2026-09', in: 1000, out: 0, income: 6, realized: 0, fees: 0 },
      { month: '2026-10', in: 500, out: 0, income: 0, realized: 40, fees: 1 },
      { month: '2026-11', in: 0, out: 100, income: 4, realized: 0, fees: 0 },
    ]);
  });
});

describe('combinePortfolios', () => {
  const a = { from: '2026-10-01', to: '2026-11-18', startValue: 1000, firstKnownDate: '2026-09-30', endValue: 1200, contributions: 100, withdrawals: 0, netDeposits: 100, gain: 100, realized: 30, income: 5, fees: 1, unrealized: 66, unknownBasisProceeds: 0 };
  const b = { ...a, startValue: 500, firstKnownDate: '2026-09-30', endValue: 450, contributions: 0, withdrawals: 20, netDeposits: -20, gain: -30, realized: -10, income: 0, fees: 0, unrealized: -20, unknownBasisProceeds: 12 };
  const series = (v: number[]) => v.map((value, i) => ({ date: ['2026-10-31', '2026-11-18'][i], value }));
  const byMonth = (inA: number) => [{ month: '2026-10', in: inA, out: 0, income: 0, realized: 0, fees: 0 }, { month: '2026-11', in: 0, out: 0, income: 0, realized: 0, fees: 0 }];

  it('adds every figure and every point', () => {
    const c = combinePortfolios([
      { period: a, series: series([1100, 1200]), byMonth: byMonth(100), trades: [], symbols: [], daily: [] },
      { period: b, series: series([480, 450]), byMonth: byMonth(0), trades: [], symbols: [], daily: [] },
    ]);
    expect(c.period.startValue).toBe(1500);
    expect(c.period.endValue).toBe(1650);
    expect(c.period.netDeposits).toBe(80);
    expect(c.period.gain).toBe(70);
    expect(c.period.realized).toBe(20);
    expect(c.period.unrealized).toBe(46);
    expect(c.period.unknownBasisProceeds).toBe(12);
    expect(c.series).toEqual([{ date: '2026-10-31', value: 1580 }, { date: '2026-11-18', value: 1650 }]);
    expect(c.byMonth[0]).toEqual({ month: '2026-10', in: 100, out: 0, income: 0, realized: 0, fees: 0 });
  });

  it('one account without a start value makes the combined gain unknown too', () => {
    const c = combinePortfolios([
      { period: a, series: series([1100, 1200]), byMonth: byMonth(100), trades: [], symbols: [], daily: [] },
      { period: { ...b, startValue: null, gain: null, unrealized: null, firstKnownDate: '2026-11-10' }, series: [{ date: '2026-11-18', value: 450 }], byMonth: byMonth(0), trades: [], symbols: [], daily: [] },
    ]);
    expect(c.period.startValue).toBeNull();
    expect(c.period.gain).toBeNull();
    expect(c.period.unrealized).toBeNull();
    expect(c.period.firstKnownDate).toBe('2026-11-10');
    // Points are summed by date; a date one account lacks is skipped so the curve never dips artificially.
    expect(c.series).toEqual([{ date: '2026-11-18', value: 1650 }]);
  });

  it('is empty for no accounts', () => {
    const c = combinePortfolios([]);
    expect(c.period.endValue).toBe(0);
    expect(c.series).toEqual([]);
  });
});

describe('a single month as the period', () => {
  it('parsePortfolioPeriod accepts the presets, a YYYY-MM month no later than this one, and defaults to ytd', () => {
    expect(parsePortfolioPeriod(undefined, '2026-12-09')).toBe('ytd');
    expect(parsePortfolioPeriod('all', '2026-12-09')).toBe('all');
    expect(parsePortfolioPeriod('2026-11', '2026-12-09')).toEqual({ month: '2026-11' });
    expect(parsePortfolioPeriod('2026-12', '2026-12-09')).toEqual({ month: '2026-12' });
    expect(parsePortfolioPeriod('2027-01', '2026-12-09')).toBeNull();   // the future
    expect(parsePortfolioPeriod('2026-13', '2026-12-09')).toBeNull();   // not a month
    expect(parsePortfolioPeriod('week', '2026-12-09')).toBeNull();
  });

  it('periodRange covers a past month whole and the current month up to today', () => {
    expect(periodRange({ month: '2026-11' }, '2026-12-09')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodRange({ month: '2026-02' }, '2026-12-09')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange({ month: '2026-12' }, '2026-12-09')).toEqual({ from: '2026-12-01', to: '2026-12-09' });
  });

  it('a past month before the balance history has no end value — never the live balance of today', () => {
    const rows = [deposit('2026-11-02', 1000), buy('2026-11-03', 'VTI', 4, 200), sell('2026-11-20', 'VTI', 4, 250)];
    const perf = computePerformance(rows);
    const f = portfolioFigures({ performance: perf, rows, snapshots: snaps([['2026-12-02', 1300]]), from: '2026-11-01', to: '2026-11-30', today: '2026-12-09', liveBalance: 1300 });
    expect(f.endValue).toBeNull();
    expect(f.startValue).toBeNull();
    expect(f.gain).toBeNull();
    // What the month's trades made is still known from the engine.
    expect(f.realized).toBe(200);
    expect(f.contributions).toBe(1000);
  });

  it('a past month inside the balance history reads the value on its last day', () => {
    const rows = [deposit('2026-11-02', 1000), buy('2026-11-03', 'VTI', 4, 200), sell('2026-11-20', 'VTI', 4, 250)];
    const perf = computePerformance(rows);
    const f = portfolioFigures({ performance: perf, rows, snapshots: snaps([['2026-10-31', 0], ['2026-11-30', 1200], ['2026-12-08', 1300]]), from: '2026-11-01', to: '2026-11-30', today: '2026-12-09', liveBalance: 1300 });
    expect(f.endValue).toBe(1200);
    expect(f.startValue).toBe(0);
    expect(f.gain).toBe(200);
  });
});

describe('closed trades in the period', () => {
  const rows = [
    deposit('2026-10-01', 5000),
    buy('2026-10-05', 'VTI', 4, 200), sell('2026-10-20', 'VTI', 4, 210),     // +40 in October
    buy('2026-11-03', 'SOXL', 10, 20), sell('2026-11-20', 'SOXL', 10, 25),   // +50 in November
    buy('2026-11-18', 'TQQQ', 5, 60), sell('2026-11-19', 'TQQQ', 5, 58),     // −10 in November
  ];
  const perf = computePerformance(rows);
  it('are the engine trades closed inside the period, newest first, with their open date', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    expect(f.trades.map((t) => [t.symbol, t.date, t.opened, t.pnl])).toEqual([['SOXL', '2026-11-20', '2026-11-03', 50], ['TQQQ', '2026-11-19', '2026-11-18', -10]]);
    expect(f.realized).toBe(40);
  });
  it('combinePortfolios labels each trade with its account and keeps them newest first', () => {
    const part = (f: ReturnType<typeof portfolioFigures>, label: string) => { const { byMonth, series, trades, symbols, daily, ...period } = f; return { period, byMonth, series, trades, symbols, daily, label }; };
    const a = portfolioFigures({ performance: perf, rows, snapshots: [], from: null, to: '2026-12-09', today: '2026-12-09' });
    const b = portfolioFigures({ performance: computePerformance([buy('2026-11-10', 'NVDA', 1, 100), sell('2026-11-25', 'NVDA', 1, 120)]), rows: [], snapshots: [], from: null, to: '2026-12-09', today: '2026-12-09' });
    const c = combinePortfolios([part(a, 'Schwab'), part(b, 'Fidelity')]);
    expect(c.trades.map((t) => [t.symbol, t.account])).toEqual([['NVDA', 'Fidelity'], ['SOXL', 'Schwab'], ['TQQQ', 'Schwab'], ['VTI', 'Schwab']]);
  });
});

describe('results by symbol in the period', () => {
  const rows = [
    deposit('2026-10-01', 5000),
    buy('2026-10-05', 'VTI', 4, 200), sell('2026-10-20', 'VTI', 4, 210),     // +40 in October — outside
    buy('2026-11-03', 'SOXL', 10, 20), sell('2026-11-20', 'SOXL', 10, 25),   // +50
    buy('2026-11-04', 'SOXL', 2, 30), sell('2026-11-21', 'SOXL', 2, 28),     // −4
    buy('2026-11-18', 'TQQQ', 5, 60), sell('2026-11-19', 'TQQQ', 5, 58),     // −10
    row({ date: '2026-11-15', amount: 3.5, type: 'cash', subtype: 'dividend', symbol: 'SCHD', name: 'Dividend' }),
    row({ date: '2026-10-15', amount: 9, type: 'cash', subtype: 'dividend', symbol: 'SCHD', name: 'Dividend' }), // outside
    row({ date: '2026-11-16', amount: -1.25, type: 'fee', subtype: 'miscellaneous fee', symbol: 'SOXL', name: 'ADR fee' }),
    dividend('2026-11-17', 0.4), // interest with no symbol: not a symbol's result
  ];
  const perf = computePerformance(rows);
  it('groups the period\'s closed trades and income by symbol, best total first', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    expect(f.symbols).toEqual([
      { symbol: 'SOXL', trades: 2, wins: 1, losses: 1, realized: 46, income: 0, fees: 1.25, total: 44.75 },
      { symbol: 'SCHD', trades: 0, wins: 0, losses: 0, realized: 0, income: 3.5, fees: 0, total: 3.5 },
      { symbol: 'TQQQ', trades: 1, wins: 0, losses: 1, realized: -10, income: 0, fees: 0, total: -10 },
    ]);
  });
  it('combinePortfolios adds the same symbol across accounts and re-sorts', () => {
    const part = (f: ReturnType<typeof portfolioFigures>, label: string) => { const { byMonth, series, trades, symbols, daily, ...period } = f; return { period, byMonth, series, trades, symbols, daily, label }; };
    const a = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    const b = portfolioFigures({ performance: computePerformance([buy('2026-11-10', 'TQQQ', 1, 50), sell('2026-11-25', 'TQQQ', 1, 150)]), rows: [], snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    const c = combinePortfolios([part(a, 'Schwab'), part(b, 'Fidelity')]);
    expect(c.symbols.map((s) => [s.symbol, s.trades, s.wins, s.total])).toEqual([['TQQQ', 2, 1, 90], ['SOXL', 2, 1, 44.75], ['SCHD', 0, 0, 3.5]]);
  });
});

describe('daily results in the period', () => {
  const rows = [
    deposit('2026-11-01', 5000),
    buy('2026-11-03', 'SOXL', 10, 20), sell('2026-11-20', 'SOXL', 10, 25),   // +50 on the 20th
    buy('2026-11-04', 'SOXL', 2, 30), sell('2026-11-20', 'SOXL', 2, 28),     // −4 on the 20th
    buy('2026-11-18', 'TQQQ', 5, 60), sell('2026-11-19', 'TQQQ', 5, 58),     // −10 on the 19th
    row({ date: '2026-11-15', amount: 3.5, type: 'cash', subtype: 'dividend', symbol: 'SCHD', name: 'Dividend' }),
    feeRow('2026-11-19', 1.25),
    buy('2026-10-05', 'VTI', 4, 200), sell('2026-10-20', 'VTI', 4, 210),     // outside
  ];
  const perf = computePerformance(rows);
  it('is one entry per day with activity, oldest first, with the day\'s realized, income, fees and trade count', () => {
    const f = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    expect(f.daily).toEqual([
      { date: '2026-11-15', realized: 0, income: 3.5, fees: 0, trades: 0 },
      { date: '2026-11-19', realized: -10, income: 0, fees: 1.25, trades: 1 },
      { date: '2026-11-20', realized: 46, income: 0, fees: 0, trades: 2 },
    ]);
  });
  it('combinePortfolios adds the same day across accounts', () => {
    const part = (f: ReturnType<typeof portfolioFigures>, label: string) => { const { byMonth, series, trades, symbols, daily, ...period } = f; return { period, byMonth, series, trades, symbols, daily, label }; };
    const a = portfolioFigures({ performance: perf, rows, snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    const b = portfolioFigures({ performance: computePerformance([buy('2026-11-10', 'NVDA', 1, 100), sell('2026-11-20', 'NVDA', 1, 120)]), rows: [], snapshots: [], from: '2026-11-01', to: '2026-11-30', today: '2026-12-09' });
    const c = combinePortfolios([part(a, 'Schwab'), part(b, 'Fidelity')]);
    expect(c.daily.map((d) => [d.date, d.realized, d.trades])).toEqual([['2026-11-15', 0, 0], ['2026-11-19', -10, 1], ['2026-11-20', 66, 3]]);
  });
});
