import { describe, expect, it } from 'vitest';
import { PERIOD_TABS, filterTrades, headlineLines, investingHeadline, periodCaption, portfolioPeriodParam, tileTone, tradeFilterTabs, tradePct, tradeStats, unknownBasisNotice, symbolTotals, symbolWinRate, netResult, resultHeadline, cumulativeDaily, calendarMonth, tradeQuality, type ClosedTrade, type PeriodFigures, type PortfolioSymbol, type PortfolioDay } from './investing';

const base: PeriodFigures = {
  from: '2026-01-01', to: '2026-11-18', startValue: 30000, firstKnownDate: '2025-06-01', endValue: 37800,
  contributions: 5000, withdrawals: 500, netDeposits: 4500, gain: 3300, realized: 2400, income: 14.37, fees: 0.36, unrealized: 886, unknownBasisProceeds: 0,
};

describe('PERIOD_TABS', () => {
  it('offers the four periods in order', () => {
    expect(PERIOD_TABS.map((t) => t.id)).toEqual(['month', 'ytd', '12m', 'all']);
  });
});

describe('periodCaption', () => {
  it('names the span the figures cover', () => {
    expect(periodCaption(base)).toBe('Jan 1 – Nov 18, 2026');
    expect(periodCaption({ ...base, from: '2025-12-01' })).toBe('Dec 1, 2025 – Nov 18, 2026');
  });
});

describe('headlineLines', () => {
  it('reads top to bottom: value start → end, what you added, the gain', () => {
    const lines = headlineLines(base);
    expect(lines.value).toEqual({ label: 'Account value', from: '$30,000', to: '$37,800' });
    expect(lines.moved).toEqual({ label: 'You added', value: '+$4,500', detail: '$5,000 in · $500 out' });
    expect(lines.result).toEqual({ label: 'Gain', value: '+$3,300', tone: 'up', pct: '+11.0%', note: null });
  });
  it('a loss and a net withdrawal read the other way', () => {
    const lines = headlineLines({ ...base, endValue: 29000, contributions: 0, withdrawals: 2000, netDeposits: -2000, gain: 1000 });
    expect(lines.moved).toEqual({ label: 'You took out', value: '-$2,000', detail: '$0 in · $2,000 out' });
    const loss = headlineLines({ ...base, endValue: 33000, gain: -1500 });
    expect(loss.result).toMatchObject({ label: 'Loss', value: '-$1,500', tone: 'down', pct: '-5.0%' });
  });
  it('without a start value the result says where the history begins', () => {
    const lines = headlineLines({ ...base, startValue: null, gain: null, unrealized: null, firstKnownDate: '2026-11-10' });
    expect(lines.value).toEqual({ label: 'Account value', from: null, to: '$37,800' });
    expect(lines.result).toEqual({ label: 'Gain', value: '—', tone: 'flat', pct: null, note: 'Value history starts Nov 10, 2026 — the gain for this period is known from the next one on.' });
  });
  it('without any history at all it says a first sync records it', () => {
    const lines = headlineLines({ ...base, startValue: null, gain: null, unrealized: null, firstKnownDate: null });
    expect(lines.result.note).toBe('No value history yet — today\'s balance is recorded from now on.');
  });
  it('a zero start value has no percentage', () => {
    expect(headlineLines({ ...base, startValue: 0, gain: 100 }).result.pct).toBeNull();
  });
});

describe('tileTone', () => {
  it('colours gains green, losses rose, and fees always rose when non-zero', () => {
    expect(tileTone(10)).toBe('var(--color-green)');
    expect(tileTone(-10)).toBe('var(--color-rose)');
    expect(tileTone(0)).toBe('var(--color-text-primary)');
    expect(tileTone(null)).toBe('var(--color-text-muted)');
    expect(tileTone(3, 'cost')).toBe('var(--color-rose)');
    expect(tileTone(0, 'cost')).toBe('var(--color-text-primary)');
  });
});

describe('unknownBasisNotice', () => {
  it('is null without unknown-cost sells', () => {
    expect(unknownBasisNotice([], 0)).toBeNull();
  });
  it('names the symbols and the proceeds', () => {
    expect(unknownBasisNotice(['SOXL', 'META'], 1234.5)).toBe('Some sells of META and SOXL had no matching purchase in Cofre\'s history, so their $1,234.50 of proceeds are not counted as gains. Only Plaid\'s history window is read; buys before it are unknown.');
    expect(unknownBasisNotice(['SOXL'], 160)).toContain('Some sells of SOXL had');
  });
});

describe('investingHeadline', () => {
  it('reduces a project portfolio to the card figures', () => {
    expect(investingHeadline({ combined: { period: base } })).toEqual({ value: 37800, gain: 3300, added: 4500, startValue: 30000 });
    expect(investingHeadline({ combined: { period: { ...base, gain: null, startValue: null } } })).toEqual({ value: 37800, gain: null, added: 4500, startValue: null });
  });
});

describe('portfolioPeriodParam', () => {
  it('sends the chosen month when the Month tab is active', () => {
    expect(portfolioPeriodParam('month', '2026-11')).toBe('2026-11');
  });
  it('sends the preset id otherwise', () => {
    expect(portfolioPeriodParam('ytd', '2026-11')).toBe('ytd');
    expect(portfolioPeriodParam('all', '2026-11')).toBe('all');
  });
});

describe('closed trades', () => {
  const trades: ClosedTrade[] = [
    { date: '2026-11-20', opened: '2026-11-03', symbol: 'SOXL', side: 'long', quantity: 10, entry: 20, exit: 25, fees: 1, pnl: 49 },
    { date: '2026-11-18', opened: '2026-11-18', symbol: 'TQQQ', side: 'long', quantity: 5, entry: 60, exit: 58, fees: 0, pnl: -10 },
    { date: '2026-11-10', opened: '2026-10-01', symbol: 'NVDA', side: 'short', quantity: 2, entry: 100, exit: 90, fees: 0, pnl: 20 },
    { date: '2026-11-05', opened: '2026-11-05', symbol: 'AAPL', side: 'long', quantity: 1, entry: 200, exit: 200, fees: 0, pnl: 0 },
  ];
  it('filterTrades keeps winners, losers or everything', () => {
    expect(filterTrades(trades, 'wins').map((t) => t.symbol)).toEqual(['SOXL', 'NVDA']);
    expect(filterTrades(trades, 'losses').map((t) => t.symbol)).toEqual(['TQQQ']);
    expect(filterTrades(trades, 'all')).toHaveLength(4);
  });
  it('tradeStats counts, nets and finds the best and worst', () => {
    expect(tradeStats(trades)).toEqual({ count: 4, wins: 2, losses: 1, winRate: 50, pnl: 59, grossWin: 69, grossLoss: 10, best: trades[0], worst: trades[1] });
    expect(tradeStats([])).toEqual({ count: 0, wins: 0, losses: 0, winRate: null, pnl: 0, grossWin: 0, grossLoss: 0, best: null, worst: null });
  });
  it('tradePct is the result on the money put in (entry × quantity), signed', () => {
    expect(tradePct(trades[0])).toBe(24.5);   // 49 on 200
    expect(tradePct(trades[1])).toBe(-3.3);   // −10 on 300 → −3.33
    expect(tradePct({ ...trades[0], entry: 0 })).toBeNull();
  });
  it('tradeFilterTabs carries the counts', () => {
    expect(tradeFilterTabs(trades).map((t) => [t.id, t.count])).toEqual([['all', 4], ['wins', 2], ['losses', 1]]);
  });
});

describe('results by symbol', () => {
  const symbols: PortfolioSymbol[] = [
    { symbol: 'SOXL', trades: 2, wins: 1, losses: 1, realized: 46, income: 0, fees: 1.25, total: 44.75 },
    { symbol: 'SCHD', trades: 0, wins: 0, losses: 0, realized: 0, income: 3.5, fees: 0, total: 3.5 },
    { symbol: 'AAPL', trades: 1, wins: 0, losses: 0, realized: 0, income: 0, fees: 0, total: 0 },
    { symbol: 'TQQQ', trades: 1, wins: 0, losses: 1, realized: -10, income: 0, fees: 0, total: -10 },
  ];
  it('symbolTotals sums the table and counts the symbols that made or lost money', () => {
    expect(symbolTotals(symbols)).toEqual({
      count: 4, winners: 2, losers: 1, trades: 4,
      realized: 36, income: 3.5, fees: 1.25, total: 38.25,
      best: symbols[0], worst: symbols[3],
    });
  });
  it('symbolTotals of nothing has no best or worst', () => {
    expect(symbolTotals([])).toEqual({ count: 0, winners: 0, losers: 0, trades: 0, realized: 0, income: 0, fees: 0, total: 0, best: null, worst: null });
  });
  it('symbolWinRate is wins over decided trades, null without any', () => {
    expect(symbolWinRate(symbols[0])).toBe(50);
    expect(symbolWinRate(symbols[2])).toBeNull();
    expect(symbolWinRate(symbols[3])).toBe(0);
  });
});

describe('the period result dashboard', () => {
  const base: PeriodFigures = {
    from: '2026-11-01', to: '2026-11-30', startValue: null, firstKnownDate: '2026-12-04', endValue: null,
    contributions: 2000, withdrawals: 0, netDeposits: 2000, gain: null, realized: 2375.93, income: 14.37, fees: 0.36, unrealized: null, unknownBasisProceeds: 0,
  };
  it('netResult is realized + dividends − fees', () => {
    expect(netResult(base)).toBe(2389.94);
  });
  it('resultHeadline leads with the net result and explains the value line from what is known', () => {
    const h = resultHeadline(base);
    expect(h.value).toBe('+$2,389.94');
    expect(h.tone).toBe('up');
    expect(h.breakdown).toBe('Realized +$2,375.93 · Dividends & interest $14.37 · Fees $0.36');
    expect(h.valueLine).toBe('Account value not recorded for this period — history starts Dec 4, 2026, so value and unrealized change are known from then on.');
    const known = resultHeadline({ ...base, startValue: 35100, endValue: 39592, gain: 2492, unrealized: 102.06 });
    expect(known.valueLine).toBe('Account value $35,100 → $39,592 · +$2,492 (+7.1%) after $2,000 added · unrealized change +$102.06');
    const endOnly = resultHeadline({ ...base, endValue: 39592 });
    expect(endOnly.valueLine).toBe('Account value $39,592 at the end of the period — history starts Dec 4, 2026, so the gain is known from the next period on.');
    expect(resultHeadline({ ...base, realized: -100, income: 0, fees: 0 }).tone).toBe('down');
  });

  const daily: PortfolioDay[] = [
    { date: '2026-11-02', realized: 120, income: 0, fees: 0, trades: 2 },
    { date: '2026-11-03', realized: -40, income: 0, fees: 0, trades: 1 },
    { date: '2026-11-13', realized: 0, income: 14.37, fees: 0.36, trades: 0 },
    { date: '2026-11-30', realized: 300.5, income: 0, fees: 0, trades: 3 },
  ];
  it('cumulativeDaily carries the running total', () => {
    expect(cumulativeDaily(daily)).toEqual([
      { date: '2026-11-02', net: 120, cumulative: 120 },
      { date: '2026-11-03', net: -40, cumulative: 80 },
      { date: '2026-11-13', net: 14.01, cumulative: 94.01 },
      { date: '2026-11-30', net: 300.5, cumulative: 394.51 },
    ]);
  });
  it('calendarMonth lays the month out Monday to Friday with weekly totals, green / red days and best / worst', () => {
    const cal = calendarMonth(daily, '2026-11');
    expect(cal.weeks).toHaveLength(5);                 // Nov 2026: Sun 1st … Mon 30th → 5 weeks with weekdays
    expect(cal.weeks[0].days.map((d) => d.dayOfMonth)).toEqual([2, 3, 4, 5, 6]);
    expect(cal.weeks[0].days[0]).toEqual({ date: '2026-11-02', dayOfMonth: 2, inMonth: true, net: 120, trades: 2 });
    expect(cal.weeks[0].days[2].net).toBeNull();        // a weekday with nothing
    expect(cal.weeks[0].total).toBe(80);
    expect(cal.weeks[4].days.map((d) => d.inMonth)).toEqual([true, false, false, false, false]); // Dec 1–4 pad the last week
    expect(cal.weeks[4].total).toBe(300.5);
    expect(cal.total).toBe(394.51);
    expect(cal.greenDays).toBe(3);
    expect(cal.redDays).toBe(1);
    expect(cal.best).toEqual({ date: '2026-11-30', net: 300.5 });
    expect(cal.worst).toEqual({ date: '2026-11-03', net: -40 });
  });
  it('tradeQuality derives profit factor, averages, expectancy, hold time and the day counts', () => {
    const trades: ClosedTrade[] = [
      { date: '2026-11-02', opened: '2026-10-30', symbol: 'SOXL', side: 'long', quantity: 10, entry: 20, exit: 28, fees: 0, pnl: 80 },
      { date: '2026-11-02', opened: '2026-11-02', symbol: 'TQQQ', side: 'long', quantity: 5, entry: 60, exit: 68, fees: 0, pnl: 40 },
      { date: '2026-11-03', opened: '2026-11-03', symbol: 'SOXS', side: 'short', quantity: 5, entry: 60, exit: 68, fees: 0, pnl: -40 },
      { date: '2026-11-30', opened: '2026-11-20', symbol: 'AMD', side: 'long', quantity: 3, entry: 100, exit: 200, fees: 0, pnl: 300.5 },
      { date: '2026-11-30', opened: null, symbol: 'VTI', side: 'long', quantity: 1, entry: 100, exit: 100, fees: 0, pnl: 0 },
    ];
    expect(tradeQuality(trades, daily)).toEqual({
      trades: 5, wins: 3, losses: 1, winRate: 75,
      grossWin: 420.5, grossLoss: 40, profitFactor: 10.51,
      avgWin: 140.17, avgLoss: 40, expectancy: 76.1,
      avgHoldDays: 3.25, longs: 4, shorts: 1,
      greenDays: 3, redDays: 1, bestDay: { date: '2026-11-30', net: 300.5 }, worstDay: { date: '2026-11-03', net: -40 },
    });
    expect(tradeQuality([], []).profitFactor).toBeNull();
    expect(tradeQuality([], []).winRate).toBeNull();
  });
});
