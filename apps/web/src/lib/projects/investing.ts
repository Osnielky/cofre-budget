/* Pure helpers for the Investing project: period tabs, the headline sentences a
   person reads top to bottom, tile toning and the unknown-cost notice. The numbers
   come from GET /investments/portfolio (apps/api/src/investments/portfolio.ts).
   Spec: docs/superpowers/specs/2026-12-02-investing-projects-design.md §3 */

export type PortfolioPeriod = 'month' | 'ytd' | '12m' | 'all';

/** The `?period=` value: the chosen `YYYY-MM` while the Month tab is active, else the preset id. */
export function portfolioPeriodParam(period: PortfolioPeriod, month: string): string {
  return period === 'month' ? month : period;
}

export interface PeriodFigures {
  from: string;
  to: string;
  startValue: number | null;
  firstKnownDate: string | null;
  /** Null for a past month the balance history does not reach. */
  endValue: number | null;
  contributions: number;
  withdrawals: number;
  netDeposits: number;
  gain: number | null;
  realized: number;
  income: number;
  fees: number;
  unrealized: number | null;
  unknownBasisProceeds: number;
}
export interface SeriesPoint { date: string; value: number }
export interface PortfolioMonth { month: string; in: number; out: number; income: number; realized: number; fees: number }
/** One closed trade from the engine (apps/api/src/investments/performance.ts `ClosedTrade`). */
export interface ClosedTrade {
  date: string; opened: string | null; symbol: string; account?: string; side: 'long' | 'short';
  quantity: number; entry: number; exit: number; fees: number; pnl: number;
}
export type TradeFilter = 'all' | 'wins' | 'losses';

export function filterTrades(trades: ClosedTrade[], filter: TradeFilter): ClosedTrade[] {
  if (filter === 'wins') return trades.filter((t) => t.pnl > 0);
  if (filter === 'losses') return trades.filter((t) => t.pnl < 0);
  return trades;
}

export interface TradeStats {
  count: number; wins: number; losses: number; winRate: number | null;
  pnl: number; grossWin: number; grossLoss: number; best: ClosedTrade | null; worst: ClosedTrade | null;
}
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;
export function tradeStats(trades: ClosedTrade[]): TradeStats {
  let wins = 0, losses = 0, grossWin = 0, grossLoss = 0, best: ClosedTrade | null = null, worst: ClosedTrade | null = null;
  for (const t of trades) {
    if (t.pnl > 0) { wins += 1; grossWin += t.pnl; if (!best || t.pnl > best.pnl) best = t; }
    else if (t.pnl < 0) { losses += 1; grossLoss += -t.pnl; if (!worst || t.pnl < worst.pnl) worst = t; }
  }
  /* Win rate over every closed trade, break-evens included — the same rule as the engine's `trades.winRate`. */
  return {
    count: trades.length, wins, losses, winRate: trades.length ? Math.round((wins / trades.length) * 1000) / 10 : null,
    pnl: round2(grossWin - grossLoss), grossWin: round2(grossWin), grossLoss: round2(grossLoss), best, worst,
  };
}

/** The result as a share of the money put in (entry × quantity), one decimal; null when nothing was put in. */
export function tradePct(t: Pick<ClosedTrade, 'pnl' | 'entry' | 'quantity'>): number | null {
  const base = Math.abs(t.entry * t.quantity);
  return base > 0 ? Math.round((t.pnl / base) * 1000) / 10 : null;
}

export function tradeFilterTabs(trades: ClosedTrade[]): { id: TradeFilter; label: string; count: number }[] {
  const s = tradeStats(trades);
  return [{ id: 'all', label: 'All', count: s.count }, { id: 'wins', label: 'Wins', count: s.wins }, { id: 'losses', label: 'Losses', count: s.losses }];
}

export interface Holding { symbol: string; name: string | null; account?: string; side: 'long' | 'short'; quantity: number; avgCost: number; costBasis: number; since: string }
export interface AccountRef { id: string; bankName: string; accountName: string; accountType: string }
export interface AccountPortfolio {
  account: AccountRef;
  meta: { kind: 'broker' | 'prop_firm'; status: string; provider: string };
  period: PeriodFigures;
  series: SeriesPoint[];
  byMonth: PortfolioMonth[];
  trades: ClosedTrade[];
  /** Results by symbol inside the period, best first. */
  symbols: PortfolioSymbol[];
  holdings: Holding[];
  unknownBasisSymbols: string[];
}
export interface ProjectPortfolio {
  project: { id: string; name: string };
  /** As queried: a preset id or `YYYY-MM`. */
  period: string;
  accounts: AccountPortfolio[];
  combined: { period: PeriodFigures; series: SeriesPoint[]; byMonth: PortfolioMonth[]; trades: ClosedTrade[]; symbols: PortfolioSymbol[] };
}

/* ── Results by symbol (the period's closed trades + dividends / fees per ticker) ── */
export interface PortfolioSymbol {
  symbol: string; trades: number; wins: number; losses: number;
  realized: number; income: number; fees: number;
  /** realized + income − fees */
  total: number;
}
export interface SymbolTotals {
  count: number; winners: number; losers: number; trades: number;
  realized: number; income: number; fees: number; total: number;
  best: PortfolioSymbol | null; worst: PortfolioSymbol | null;
}
const r2 = (n: number) => Math.round(n * 100) / 100 + 0;
/** The table's summary: every column added up, how many symbols made or lost money, the best and worst. */
export function symbolTotals(symbols: PortfolioSymbol[]): SymbolTotals {
  const t: SymbolTotals = { count: symbols.length, winners: 0, losers: 0, trades: 0, realized: 0, income: 0, fees: 0, total: 0, best: null, worst: null };
  for (const s of symbols) {
    t.trades += s.trades; t.realized += s.realized; t.income += s.income; t.fees += s.fees; t.total += s.total;
    if (s.total > 0) { t.winners += 1; if (!t.best || s.total > t.best.total) t.best = s; }
    else if (s.total < 0) { t.losers += 1; if (!t.worst || s.total < t.worst.total) t.worst = s; }
  }
  return { ...t, realized: r2(t.realized), income: r2(t.income), fees: r2(t.fees), total: r2(t.total) };
}
/** Wins over the trades that made or lost money (a break-even trade decides nothing); null without any. */
export function symbolWinRate(s: PortfolioSymbol): number | null {
  const decided = s.wins + s.losses;
  return decided === 0 ? null : Math.round((s.wins / decided) * 100);
}

export const PERIOD_TABS: readonly { id: PortfolioPeriod; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'ytd', label: 'YTD' },
  { id: '12m', label: '12 months' },
  { id: 'all', label: 'All time' },
];

const whole = (n: number) => `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const signedWhole = (n: number) => (n === 0 ? '$0' : n < 0 ? `-${whole(n)}` : `+${whole(n)}`);
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "Jan 1 – Nov 18, 2026", or both years when the span crosses one. */
export function periodCaption(f: Pick<PeriodFigures, 'from' | 'to'>): string {
  const from = new Date(`${f.from}T12:00:00`), to = new Date(`${f.to}T12:00:00`);
  const sameYear = from.getFullYear() === to.getFullYear();
  const start = from.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  return `${start} – ${longDate(f.to)}`;
}

export interface HeadlineLines {
  value: { label: string; from: string | null; to: string | null };
  moved: { label: string; value: string; detail: string };
  result: { label: string; value: string; tone: 'up' | 'down' | 'flat'; pct: string | null; note: string | null };
}

/** The three lines of the headline block. */
export function headlineLines(f: PeriodFigures): HeadlineLines {
  const tookOut = f.netDeposits < 0;
  const gain = f.gain;
  const pct = gain != null && f.startValue != null && f.startValue > 0 ? `${gain >= 0 ? '+' : '-'}${(Math.abs(gain) / f.startValue * 100).toFixed(1)}%` : null;
  let note: string | null = null;
  if (gain == null) {
    note = f.endValue == null && f.firstKnownDate
      ? `Value history starts ${longDate(f.firstKnownDate)} — this month's value and gain are not known; what the trades made is.`
      : f.firstKnownDate
        ? `Value history starts ${longDate(f.firstKnownDate)} — the gain for this period is known from the next one on.`
        : 'No value history yet — today\'s balance is recorded from now on.';
  }
  return {
    value: { label: 'Account value', from: f.startValue == null ? null : whole(f.startValue), to: f.endValue == null ? null : whole(f.endValue) },
    moved: { label: tookOut ? 'You took out' : 'You added', value: signedWhole(f.netDeposits), detail: `${whole(f.contributions)} in · ${whole(f.withdrawals)} out` },
    result: {
      label: gain != null && gain < 0 ? 'Loss' : 'Gain',
      value: gain == null ? '—' : signedWhole(gain),
      tone: gain == null || gain === 0 ? 'flat' : gain > 0 ? 'up' : 'down',
      pct, note,
    },
  };
}

/** Value colour for a breakdown tile. A `cost` figure (fees) is rose whenever it is non-zero. */
export function tileTone(n: number | null, kind: 'result' | 'cost' = 'result'): string {
  if (n == null) return 'var(--color-text-muted)';
  if (n === 0) return 'var(--color-text-primary)';
  if (kind === 'cost') return 'var(--color-rose)';
  return n > 0 ? 'var(--color-green)' : 'var(--color-rose)';
}

export function unknownBasisNotice(symbols: string[], proceeds: number): string | null {
  if (!symbols.length) return null;
  const list = [...symbols].sort();
  const names = list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  const money = `$${proceeds.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Some sells of ${names} had no matching purchase in Cofre's history, so their ${money} of proceeds are not counted as gains. Only Plaid's history window is read; buys before it are unknown.`;
}

/** What the Projects overview card shows for an investing project. */
export interface InvestingHeadline { value: number | null; gain: number | null; added: number; startValue: number | null }
export function investingHeadline(p: { combined: { period: Pick<PeriodFigures, 'endValue' | 'gain' | 'netDeposits' | 'startValue'> } }): InvestingHeadline {
  const f = p.combined.period;
  return { value: f.endValue, gain: f.gain, added: f.netDeposits, startValue: f.startValue };
}
