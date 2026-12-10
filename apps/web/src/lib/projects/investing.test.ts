import { describe, expect, it } from 'vitest';
import { PERIOD_TABS, filterTrades, headlineLines, investingHeadline, periodCaption, portfolioPeriodParam, tileTone, tradeFilterTabs, tradePct, tradeStats, unknownBasisNotice, symbolTotals, symbolWinRate, type ClosedTrade, type PeriodFigures, type PortfolioSymbol } from './investing';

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
