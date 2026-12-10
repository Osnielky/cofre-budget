/* What an investing account is worth and why it changed. Pure: no I/O, no clock.
   Spec: docs/superpowers/specs/2026-12-02-investing-projects-design.md §3.

   The headline is balance-based: value at the end of the period minus value at the
   start minus the money the owner moved in or out is the gain (or loss). The engine's
   realized P&L, income and fees then explain part of that gain; what is left is the
   move of the positions still held. Values and deposits are date-granular; realized,
   income and fees come from the engine's month buckets, and every period the UI
   offers is month-aligned so the two agree. */

import { classifyActivity, type ActivityRow, type ClosedTrade, type PerformanceSummary } from './performance';

export type PortfolioPeriodPreset = 'month' | 'ytd' | '12m' | 'all';
export const PORTFOLIO_PERIODS: PortfolioPeriodPreset[] = ['month', 'ytd', '12m', 'all'];
/** A preset, or one calendar month (`{ month: 'YYYY-MM' }`, sent as `?period=YYYY-MM`). */
export type PortfolioPeriod = PortfolioPeriodPreset | { month: string };

/** The `?period=` query → a period, `'ytd'` when absent, null when it is neither a
    preset nor a real month up to the current one. */
export function parsePortfolioPeriod(raw: string | undefined, today: string): PortfolioPeriod | null {
  if (!raw) return 'ytd';
  if ((PORTFOLIO_PERIODS as string[]).includes(raw)) return raw as PortfolioPeriodPreset;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return null;
  return raw <= today.slice(0, 7) ? { month: raw } : null;
}

export interface Snapshot { date: string; balance: number }
export interface SeriesPoint { date: string; value: number }
export interface PortfolioMonth { month: string; in: number; out: number; income: number; realized: number; fees: number }

export interface PeriodFigures {
  from: string;
  to: string;
  /** Value the day before `from`; null when the balance history starts later. */
  startValue: number | null;
  /** First day a balance was recorded, or null when there is none yet. */
  firstKnownDate: string | null;
  /** Value on `to`: the snapshot that day (or the live balance when `to` is today); null for
      a past period the balance history does not reach. */
  endValue: number | null;
  contributions: number;
  withdrawals: number;
  /** contributions − withdrawals */
  netDeposits: number;
  /** endValue − startValue − netDeposits; null without a start value. */
  gain: number | null;
  realized: number;
  income: number;
  fees: number;
  /** gain − realized − income + fees: the move of the positions still held. Null without a start value. */
  unrealized: number | null;
  /** Whole-history figure from the engine (plain sells that found no purchase); not a gain. */
  unknownBasisProceeds: number;
}

const cents = (n: number) => Math.round(n * 100) / 100 + 0;
const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (date: string) => date.slice(0, 7);
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** `YYYY-MM` shifted by `n` months. */
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}
/** Last calendar day of `YYYY-MM`. */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return ymd(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}
function dayBefore(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return ymd(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate());
}
/** Every `YYYY-MM` from `from`'s month to `to`'s month, oldest first. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/** The dates a period covers; `from` is null for all time. */
export function periodRange(period: PortfolioPeriod, today: string): { from: string | null; to: string } {
  const month = monthOf(today);
  if (typeof period === 'object') {
    const end = monthEnd(period.month);
    return { from: `${period.month}-01`, to: end < today ? end : today };
  }
  switch (period) {
    case 'month': return { from: `${month}-01`, to: today };
    case 'ytd': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case '12m': return { from: `${shiftMonth(month, -11)}-01`, to: today };
    default: return { from: null, to: today };
  }
}

const sorted = (snapshots: Snapshot[]) => [...snapshots].sort((a, b) => a.date.localeCompare(b.date));

/** The last recorded balance on or before `date`, or null before the history starts. */
export function valueAt(snapshots: Snapshot[], date: string): number | null {
  let found: number | null = null;
  for (const s of sorted(snapshots)) {
    if (s.date > date) break;
    found = Number(s.balance);
  }
  return found;
}

/** One point per month end inside the range, then the value on `to`. Months before
    the first snapshot are left out rather than drawn at zero. */
export function valueSeries(snapshots: Snapshot[], from: string | null, to: string): SeriesPoint[] {
  const history = sorted(snapshots);
  if (!history.length) return [];
  const start = from ?? history[0].date;
  const points: SeriesPoint[] = [];
  for (const month of monthsBetween(start, to)) {
    const end = monthEnd(month);
    if (end >= to) break;
    const value = valueAt(history, end);
    if (value != null) points.push({ date: end, value });
  }
  const last = valueAt(history, to);
  if (last != null) points.push({ date: to, value: last });
  return points;
}

export interface PortfolioInput {
  performance: PerformanceSummary;
  rows: Pick<ActivityRow, 'date' | 'amount' | 'type' | 'subtype' | 'quantity' | 'symbol'>[];
  snapshots: Snapshot[];
  from: string | null;
  to: string;
  today: string;
  /** The account's balance right now, used as the end value when no snapshot exists yet. */
  liveBalance?: number | null;
}

/** One symbol's result inside the period: its closed trades, the dividends / interest
    it paid and the fees filed under it. `total = realized + income − fees`. Unlike the
    engine's whole-history `bySymbol`, this follows the period picker. */
export interface PortfolioSymbol {
  symbol: string;
  trades: number;
  wins: number;
  losses: number;
  realized: number;
  income: number;
  fees: number;
  total: number;
}

/** One day with activity inside the period: realized P&L of the trades closed that day,
    dividends / interest received, fees charged, and how many trades closed. */
export interface PortfolioDay { date: string; realized: number; income: number; fees: number; trades: number }

export interface PortfolioFigures {
  period: PeriodFigures;
  series: SeriesPoint[];
  byMonth: PortfolioMonth[];
  /** The trades closed inside the period, newest first (labelled with `account` when combined). */
  trades: ClosedTrade[];
  /** Results by symbol inside the period, best total first. */
  symbols: PortfolioSymbol[];
  /** Days with activity inside the period, oldest first (the P&L curve and the calendar). */
  daily: PortfolioDay[];
}

const roundDay = (d: PortfolioDay): PortfolioDay => ({ ...d, realized: cents(d.realized), income: cents(d.income), fees: cents(d.fees) });

/** The period's closed trades plus its income / fee rows, bucketed by day. */
function daysInPeriod(trades: ClosedTrade[], rows: PortfolioInput['rows'], from: string, to: string): PortfolioDay[] {
  const map = new Map<string, PortfolioDay>();
  const at = (date: string) => {
    let d = map.get(date);
    if (!d) { d = { date, realized: 0, income: 0, fees: 0, trades: 0 }; map.set(date, d); }
    return d;
  };
  for (const t of trades) { const d = at(t.date); d.realized += t.pnl; d.trades += 1; }
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    const kind = classifyActivity(r);
    if (kind === 'income') at(r.date).income += Number(r.amount) || 0;
    else if (kind === 'fee') at(r.date).fees += Math.abs(Number(r.amount) || 0);
    else if (kind === 'cash_in_lieu') at(r.date).realized += Number(r.amount) || 0;
  }
  return [...map.values()].map(roundDay).sort((a, b) => a.date.localeCompare(b.date));
}

const sortSymbols = (list: Iterable<PortfolioSymbol>): PortfolioSymbol[] =>
  [...list].map((x) => ({ ...x, realized: cents(x.realized), income: cents(x.income), fees: cents(x.fees), total: cents(x.realized + x.income - x.fees) }))
    .sort((a, b) => b.total - a.total || a.symbol.localeCompare(b.symbol));

/** Closed trades plus the symbol-tagged income and fee rows of the period, by symbol. */
function symbolsInPeriod(trades: ClosedTrade[], rows: PortfolioInput['rows'], from: string, to: string): PortfolioSymbol[] {
  const map = new Map<string, PortfolioSymbol>();
  const at = (symbol: string) => {
    let s = map.get(symbol);
    if (!s) { s = { symbol, trades: 0, wins: 0, losses: 0, realized: 0, income: 0, fees: 0, total: 0 }; map.set(symbol, s); }
    return s;
  };
  for (const t of trades) {
    const s = at(t.symbol);
    s.trades += 1; s.realized += t.pnl;
    if (t.pnl > 0) s.wins += 1; else if (t.pnl < 0) s.losses += 1;
  }
  for (const r of rows) {
    if (!r.symbol || r.date < from || r.date > to) continue;
    const kind = classifyActivity(r);
    if (kind === 'income') at(r.symbol).income += Number(r.amount) || 0;
    else if (kind === 'fee') at(r.symbol).fees += Math.abs(Number(r.amount) || 0);
  }
  return sortSymbols(map.values());
}

export function portfolioFigures(input: PortfolioInput): PeriodFigures & { byMonth: PortfolioMonth[]; series: SeriesPoint[]; trades: ClosedTrade[]; symbols: PortfolioSymbol[]; daily: PortfolioDay[] } {
  const history = sorted(input.snapshots);
  const firstKnownDate = history[0]?.date ?? null;
  const open = input.from == null;
  const from = input.from ?? input.performance.from ?? firstKnownDate ?? input.to;
  const to = input.to;

  /* Start value: the balance the evening before the period began. When the history
     begins exactly on `from`, that first snapshot stands in for it. */
  let startValue: number | null = null;
  if (!open) {
    startValue = valueAt(history, dayBefore(from));
    if (startValue == null && firstKnownDate === from) startValue = Number(history[0].balance);
  }
  /* The live balance only stands in for today; a past month the history does not
     reach has no end value rather than today's. */
  const endValue = valueAt(history, to) ?? (to === input.today && input.liveBalance != null ? Number(input.liveBalance) : to === input.today ? 0 : null);

  const months = new Map<string, PortfolioMonth>(
    monthsBetween(from, to).map((month) => [month, { month, in: 0, out: 0, income: 0, realized: 0, fees: 0 }]),
  );
  let contributions = 0;
  let withdrawals = 0;
  for (const r of input.rows) {
    if (r.date < from || r.date > to) continue;
    const kind = classifyActivity(r);
    const amount = Math.abs(Number(r.amount) || 0);
    const bucket = months.get(monthOf(r.date));
    if (kind === 'contribution') { contributions += amount; if (bucket) bucket.in += amount; }
    else if (kind === 'withdrawal') { withdrawals += amount; if (bucket) bucket.out += amount; }
  }
  let realized = 0;
  let income = 0;
  let fees = 0;
  for (const m of input.performance.byMonth) {
    const bucket = months.get(m.month);
    if (!bucket) continue;
    bucket.realized += m.realized; bucket.income += m.income; bucket.fees += m.fees;
    realized += m.realized; income += m.income; fees += m.fees;
  }

  const trades = input.performance.closedTrades.filter((t) => t.date >= from && t.date <= to).reverse();
  const netDeposits = contributions - withdrawals;
  const gain = startValue == null || endValue == null ? null : endValue - startValue - netDeposits;
  const unrealized = gain == null ? null : gain - realized - income + fees;
  return {
    from, to, startValue, firstKnownDate, endValue: endValue == null ? null : cents(endValue),
    contributions: cents(contributions), withdrawals: cents(withdrawals), netDeposits: cents(netDeposits),
    gain: gain == null ? null : cents(gain),
    realized: cents(realized), income: cents(income), fees: cents(fees),
    unrealized: unrealized == null ? null : cents(unrealized),
    unknownBasisProceeds: input.performance.unknownBasisProceeds,
    byMonth: [...months.values()].map((m) => ({ ...m, in: cents(m.in), out: cents(m.out), income: cents(m.income), realized: cents(m.realized), fees: cents(m.fees) })),
    series: valueSeries(history, input.from, to),
    trades,
    symbols: symbolsInPeriod(trades, input.rows, from, to),
    daily: daysInPeriod(trades, input.rows, from, to),
  };
}

/** Several accounts' figures added together. The start value (and so the gain) is
    unknown as soon as one account's history starts inside the period; the value
    curve keeps only the dates every account has a point for. */
export function combinePortfolios(parts: (PortfolioFigures & { label?: string })[]): PortfolioFigures {
  const sum = (f: (p: PeriodFigures) => number) => cents(parts.reduce((s, p) => s + f(p.period), 0));
  const sumNullable = (f: (p: PeriodFigures) => number | null) =>
    parts.some((p) => f(p.period) == null) ? null : sum((p) => f(p) as number);
  const first = parts[0]?.period;
  const knownDates = parts.map((p) => p.period.firstKnownDate);
  const period: PeriodFigures = {
    from: first?.from ?? '', to: first?.to ?? '',
    startValue: parts.length ? sumNullable((p) => p.startValue) : null,
    firstKnownDate: knownDates.some((d) => d == null) ? null : knownDates.reduce((a, b) => (a! > b! ? a : b), knownDates[0] ?? null),
    endValue: parts.length ? sumNullable((p) => p.endValue) : 0,
    contributions: sum((p) => p.contributions), withdrawals: sum((p) => p.withdrawals), netDeposits: sum((p) => p.netDeposits),
    gain: parts.length ? sumNullable((p) => p.gain) : null,
    realized: sum((p) => p.realized), income: sum((p) => p.income), fees: sum((p) => p.fees),
    unrealized: parts.length ? sumNullable((p) => p.unrealized) : null,
    unknownBasisProceeds: sum((p) => p.unknownBasisProceeds),
  };
  const dates = parts.length
    ? parts.map((p) => new Set(p.series.map((s) => s.date))).reduce((acc, set) => new Set([...acc].filter((d) => set.has(d))))
    : new Set<string>();
  const series = [...dates].sort().map((date) => ({
    date, value: cents(parts.reduce((s, p) => s + (p.series.find((x) => x.date === date)?.value ?? 0), 0)),
  }));
  const byMonthMap = new Map<string, PortfolioMonth>();
  for (const p of parts) for (const m of p.byMonth) {
    const b = byMonthMap.get(m.month) ?? { month: m.month, in: 0, out: 0, income: 0, realized: 0, fees: 0 };
    b.in = cents(b.in + m.in); b.out = cents(b.out + m.out); b.income = cents(b.income + m.income); b.realized = cents(b.realized + m.realized); b.fees = cents(b.fees + m.fees);
    byMonthMap.set(m.month, b);
  }
  const trades = parts.flatMap((p) => p.trades.map((t) => (p.label ? { ...t, account: p.label } : t)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const symbolMap = new Map<string, PortfolioSymbol>();
  for (const p of parts) for (const s of p.symbols) {
    const b = symbolMap.get(s.symbol) ?? { symbol: s.symbol, trades: 0, wins: 0, losses: 0, realized: 0, income: 0, fees: 0, total: 0 };
    b.trades += s.trades; b.wins += s.wins; b.losses += s.losses; b.realized += s.realized; b.income += s.income; b.fees += s.fees;
    symbolMap.set(s.symbol, b);
  }
  const dayMap = new Map<string, PortfolioDay>();
  for (const p of parts) for (const d of p.daily ?? []) {
    const b = dayMap.get(d.date) ?? { date: d.date, realized: 0, income: 0, fees: 0, trades: 0 };
    b.realized += d.realized; b.income += d.income; b.fees += d.fees; b.trades += d.trades;
    dayMap.set(d.date, b);
  }
  return {
    period, series, byMonth: [...byMonthMap.values()].sort((a, b) => a.month.localeCompare(b.month)), trades,
    symbols: sortSymbols(symbolMap.values()),
    daily: [...dayMap.values()].map(roundDay).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
