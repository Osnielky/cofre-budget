'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { StretchTabs } from '@/components/ui/StretchTabs';
import StatTile from '@/components/StatTile';
import BankLogo from '@/components/BankLogo';
import { BANKS } from '@/components/BankSelect';
import { useThemeColors } from '@/components/ThemeProvider';
import { fmtAxis, makeChartTheme } from '@/components/dashboard/chartTheme';
import { useNarrowScreen } from '@/hooks/useNarrowScreen';
import PeriodPicker from '@/components/PeriodPicker';
import { monthKey } from '@/lib/period';
import { PERIOD_TABS, filterTrades, periodCaption, portfolioPeriodParam, tradeFilterTabs, tradePct, tradeStats, unknownBasisNotice, symbolTotals, symbolWinRate, resultHeadline, cumulativeDaily, calendarMonth, tradeQuality, type AccountPortfolio, type ClosedTrade, type PortfolioSymbol, type PortfolioDay, type PeriodFigures, type PortfolioMonth, type PortfolioPeriod, type ProjectPortfolio, type SeriesPoint, type TradeFilter } from '@/lib/projects/investing';
import { accountStatusLine, ago, allocationSlices, kpiTiles, money, refreshableItems, signedPct, type AccountHoldings, type HoldingRow, type HoldingsResult, type KpiTile, type ProjectHoldings } from '@/lib/projects/holdings';
import { panel } from '../TradingPerformance';
import MoveAccountModal from '../MoveAccountModal';
import RemoveAccountModal from '../RemoveAccountModal';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';
const shortMonth = (key: string) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(key.slice(5, 7)) - 1];
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const TONE = { up: 'var(--color-green)', down: 'var(--color-rose)', flat: 'var(--color-text-primary)', muted: 'var(--color-text-muted)', cost: 'var(--color-rose)' } as const;
const toneOf = (n: number | null | undefined): keyof typeof TONE => (n == null ? 'muted' : n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
/** "10 shares" on phones, the bare figure in the Qty column. */
const qtyLabel = (q: number, withUnit = true) => {
  const n = Math.abs(q).toLocaleString('en-US', { maximumFractionDigits: 4 });
  return withUnit ? `${n} share${Math.abs(q) === 1 ? '' : 's'}` : n;
};
const eyebrow = 'text-fine font-semibold uppercase tracking-wider';
const ghostBtn = 'text-fine font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-60';
const ghostStyle = { color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' } as const;

/* The Investing project as a dashboard: toolbar (period · Refresh), the value hero,
   six KPI tiles, the accounts it follows, value curve + allocation, the positions
   table, flows and income by month. Two reads: /investments/portfolio (period
   figures, balance history) and /investments/holdings (today's positions, priced
   by the broker where the account is connected). Refresh syncs every bank link
   behind the accounts (POST /plaid/sync/:itemId) and re-reads both. */
export default function InvestingSection({ project, accountId, onSelectAccount, onProjectChanged, onEditProject, onMoved, refreshKey = 0 }: {
  project: { id: string; name: string }; accountId: string | null; onSelectAccount: (id: string | null) => void;
  onProjectChanged: () => Promise<void>; onEditProject: () => void; onMoved: (target: { id: string; type: string }) => Promise<void>; refreshKey?: number;
}) {
  const [period, setPeriod] = useState<PortfolioPeriod>('ytd');
  /** The month shown while the Month tab is active; starts on the current one. */
  const [month, setMonth] = useState<string>(() => monthKey(new Date()));
  const periodParam = portfolioPeriodParam(period, month);
  const [data, setData] = useState<ProjectPortfolio | null>(null);
  const [holdings, setHoldings] = useState<ProjectHoldings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const latest = useRef(0);

  const loadPortfolio = useCallback(async () => {
    const id = ++latest.current;
    setError(null);
    try {
      const r = await fetch(`${API}/investments/portfolio?projectId=${encodeURIComponent(project.id)}&period=${periodParam}`, { credentials: 'include' });
      if (!r.ok) throw new Error(`${r.status}`);
      const json = await r.json();
      if (id === latest.current) setData(json);
    } catch { if (id === latest.current) setError('Could not load the portfolio'); }
  }, [project.id, periodParam]);
  const loadHoldings = useCallback(async (fresh = false) => {
    try {
      const r = await fetch(`${API}/investments/holdings?projectId=${encodeURIComponent(project.id)}${fresh ? '&refresh=1' : ''}`, { credentials: 'include' });
      if (r.ok) setHoldings(await r.json());
    } catch { /* the page stands on the portfolio alone */ }
  }, [project.id]);
  useEffect(() => { setData(null); setHoldings(null); setRefreshNote(null); }, [project.id]);
  useEffect(() => { loadPortfolio(); }, [loadPortfolio, refreshKey]);
  useEffect(() => { loadHoldings(); }, [loadHoldings, refreshKey]);

  /** Sync the given bank links, then re-read everything. `scope` names what the spinner belongs to. */
  const refresh = useCallback(async (itemIds: string[], scope: string) => {
    setRefreshing(scope); setRefreshNote(null);
    let failed = 0;
    for (const id of itemIds) {
      const r = await fetch(`${API}/plaid/sync/${id}`, { method: 'POST', credentials: 'include' }).catch(() => null);
      if (!r || !r.ok) failed += 1;
    }
    await Promise.all([loadPortfolio(), loadHoldings(true)]);
    setRefreshNote(failed
      ? { text: `${failed} bank link${failed === 1 ? '' : 's'} could not be synced — try again or reconnect it in Settings`, tone: 'warn' }
      : { text: `Updated ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`, tone: 'ok' });
    setRefreshing(null);
  }, [loadPortfolio, loadHoldings]);

  const current = data && accountId ? data.accounts.find((a) => a.account.id === accountId) ?? null : null;
  useEffect(() => { if (data && accountId && !current) onSelectAccount(null); }, [data, accountId, current, onSelectAccount]);

  if (error && !data) return <p className="text-xs" style={{ color: 'var(--color-text-muted)' }} role="alert">{error}.</p>;
  if (!data) return <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Loading portfolio…</p>;

  if (data.accounts.length === 0) {
    return (
      <div className="px-4 py-8 text-center rounded-xl flex flex-col items-center gap-2" style={{ border: '1px dashed var(--color-border)' }} data-testid="investing-empty">
        <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>No account followed yet</p>
        <p className="text-xs max-w-md" style={{ color: 'var(--color-text-secondary)' }}>Pick the brokerage or IRA this project tracks and Cofre reads its value, positions, deposits and gains from the account itself. Nothing to categorize.</p>
        <button type="button" onClick={onEditProject} className="mt-1 px-3 py-1.5 text-xs font-semibold rounded-lg text-white btn-gold">Choose accounts</button>
      </div>
    );
  }

  const several = data.accounts.length > 1;
  const view = current ?? null;
  const hview = holdings && accountId ? holdings.accounts.find((a) => a.account.id === accountId) ?? null : null;
  const figures: PeriodFigures = view ? view.period : data.combined.period;
  const series = view ? view.series : data.combined.series;
  const byMonth = view ? view.byMonth : data.combined.byMonth;
  const daily = view ? view.daily : data.combined.daily;
  const trades = view ? view.trades : data.combined.trades;
  const symbols = view ? view.symbols : data.combined.symbols;
  const result: HoldingsResult | null = holdings ? (hview ?? holdings.combined) : null;
  const unknownSymbols = view ? view.unknownBasisSymbols : [...new Set(data.accounts.flatMap((a) => a.unknownBasisSymbols))];
  const notice = unknownBasisNotice(unknownSymbols, figures.unknownBasisProceeds);
  const items = holdings ? refreshableItems(view ? holdings.accounts.filter((a) => a.account.id === view.account.id) : holdings.accounts) : [];
  const scopeLabel = view ? view.account.bankName : several ? 'Portfolio' : data.accounts[0].account.bankName;

  return (
    <section className="flex flex-col gap-4" data-testid="investing-section">
      {error && <p className="text-xs" style={{ color: 'var(--color-text-muted)' }} role="alert">{error}.</p>}

      {/* ── Toolbar: period · (focused account) · prices freshness · Refresh ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <StretchTabs items={PERIOD_TABS} value={period} onChange={setPeriod} size="sm" ariaLabel="Period" />
          {period === 'month' && (
            <PeriodPicker mode="month" size="sm" ariaLabel="Month" value={{ kind: 'month', month }}
              onChange={(p) => { if (p.kind === 'month') setMonth(p.month); }} />
          )}
          {view && several && (
            <button type="button" onClick={() => onSelectAccount(null)} className="text-fine font-semibold px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5"
              style={{ color: 'var(--color-primary)', background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)' }} data-testid="investing-show-all">
              {view.account.bankName} · {view.account.accountName} <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {refreshNote
            ? <span className="text-fine" style={{ color: refreshNote.tone === 'warn' ? 'var(--color-amber)' : 'var(--color-text-muted)' }} role="status">{refreshNote.text}</span>
            : holdings?.asOf && <span className="text-fine" style={{ color: 'var(--color-text-muted)' }}>Prices {ago(holdings.asOf)}</span>}
          <button type="button" onClick={() => refresh(items, 'all')} disabled={!!refreshing || items.length === 0} data-testid="investing-refresh"
            title={items.length === 0 ? 'No connected account to refresh — manual balances are updated in Settings' : 'Sync the bank and reload prices and transactions'}
            className="inline-flex items-center gap-1.5 text-fine font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50"
            style={{ color: 'var(--color-text-primary)', background: 'var(--color-elevated)', border: '1px solid var(--color-border)' }}>
            <RefreshIcon spinning={refreshing === 'all'} />
            {refreshing === 'all' ? 'Updating…' : 'Refresh'}
          </button>
        </div>
      </div>

      <ResultHero f={figures} scopeLabel={scopeLabel} />
      <KpiTiles f={figures} result={result} />

      {/* ── How the period went: the running P&L and, in the Month view, the trading calendar ── */}
      {period === 'month' ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <PnlCurve daily={daily} />
          <PnlCalendar daily={daily} month={month} />
        </div>
      ) : (
        <PnlCurve daily={daily} />
      )}
      <TradeQualityStrip trades={trades} daily={daily} />

      <AccountsPanel projectId={project.id} accounts={holdings?.accounts ?? []} portfolio={data.accounts} selectedId={view?.account.id ?? null} several={several}
        onSelect={onSelectAccount} refreshing={refreshing} onRefresh={(itemId) => refresh([itemId], itemId)}
        onChanged={onProjectChanged} onMoved={onMoved} onRemoved={async () => { await onProjectChanged(); onSelectAccount(null); }} />

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3 min-w-0"><ValueChart series={series} /></div>
        <div className="xl:col-span-2 min-w-0"><Allocation result={result} /></div>
      </div>

      <Positions result={result} withAccount={!hview && several} />

      <ClosedTrades trades={trades} withAccount={!view && several} />

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3 min-w-0"><BySymbol symbols={symbols} /></div>
        <div className="xl:col-span-2 min-w-0"><SymbolBars symbols={symbols} /></div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <FlowsByMonth months={byMonth} />
        <IncomeByMonth months={byMonth} />
      </div>
      {notice && (
        <p className="text-xs leading-relaxed px-3.5 py-3 rounded-xl" data-testid="unknown-basis-notice"
          style={{ background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--color-amber) 30%, transparent)', color: 'var(--color-text-secondary)' }}>
          {notice}
        </p>
      )}
    </section>
  );
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={spinning ? 'animate-spin' : ''}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
    </svg>
  );
}

/* ── Hero: the period's net result (always known) and what the account value did ── */
function ResultHero({ f, scopeLabel }: { f: PeriodFigures; scopeLabel: string }) {
  const h = resultHeadline(f);
  return (
    <div className="p-4 sm:p-5 flex flex-col gap-2" style={panel} data-testid="investing-headline">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{scopeLabel} · net result</p>
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{periodCaption(f)}</p>
      </div>
      <p className="text-3xl sm:text-4xl font-bold tabular-nums leading-none" style={{ color: TONE[h.tone] }} data-testid="investing-net-result">{h.value}</p>
      <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>{h.breakdown}</p>
      <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{h.valueLine}</p>
    </div>
  );
}

/* ── P&L over the period: a bar per day with activity, the running total as a line ── */
function PnlCurve({ daily }: { daily: PortfolioDay[] }) {
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const narrow = useNarrowScreen();
  const points = useMemo(() => cumulativeDaily(daily), [daily]);
  const last = points[points.length - 1];
  return (
    <div className="p-3 sm:p-4 h-full" style={panel} data-testid="investing-pnl-curve">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>P&L over the period</p>
        {last && <p className="text-fine tabular-nums" style={{ color: 'var(--color-text-muted)' }}>{points.length} active day{points.length === 1 ? '' : 's'} · ends at <span className="font-semibold" style={{ color: TONE[toneOf(last.cumulative)] }}>{money(last.cumulative, true)}</span></p>}
      </div>
      {points.length === 0 ? (
        <p className="text-xs px-3 py-6 text-center" style={{ color: 'var(--color-text-muted)' }}>Nothing was closed or paid out in this period.</p>
      ) : (
        <div style={{ height: narrow ? 180 : 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid {...theme.grid} />
              <XAxis dataKey="date" {...theme.xAxis} tickFormatter={shortDate} minTickGap={28} />
              <YAxis {...theme.yAxis} domain={['auto', 'auto']} tickFormatter={(v) => `$${Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`} />
              <Tooltip {...theme.tooltip} labelFormatter={(d) => longDate(String(d))} formatter={(v, name) => [money(Number(v), true), name === 'net' ? 'Day' : 'Running total']} />
              <ReferenceLine y={0} stroke="var(--color-border)" />
              <Bar dataKey="net" name="net" maxBarSize={18} radius={[3, 3, 0, 0]}>
                {points.map((pt) => <Cell key={pt.date} fill={pt.net >= 0 ? c.green : c.rose} fillOpacity={0.85} />)}
              </Bar>
              <Line type="monotone" dataKey="cumulative" name="cumulative" stroke={c.sky} strokeWidth={2} dot={points.length <= 20} activeDot={{ r: 4 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* ── The month as a trading calendar: one cell per weekday, tinted by the day's result ── */
function PnlCalendar({ daily, month }: { daily: PortfolioDay[]; month: string }) {
  const cal = useMemo(() => calendarMonth(daily, month), [daily, month]);
  const max = Math.max(1, ...cal.weeks.flatMap((w) => w.days.map((d) => Math.abs(d.net ?? 0))));
  const narrow = useNarrowScreen();
  const short = (n: number) => {
    const a = Math.abs(n);
    const s = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : a >= 100 ? a.toFixed(0) : a.toFixed(a >= 10 ? 0 : 2);
    return `${n < 0 ? '-' : '+'}$${s}`;
  };
  const cellBg = (net: number | null) => {
    if (net == null || net === 0) return 'var(--color-elevated)';
    const pct = Math.round(12 + 48 * Math.min(1, Math.abs(net) / max));
    return `color-mix(in srgb, ${net > 0 ? 'var(--color-green)' : 'var(--color-rose)'} ${pct}%, transparent)`;
  };
  return (
    <div className="p-3 sm:p-4 h-full" style={panel} data-testid="investing-calendar">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Daily P&L calendar</p>
        <p className="text-fine tabular-nums" style={{ color: 'var(--color-text-muted)' }} data-testid="investing-calendar-summary">
          <span style={{ color: 'var(--color-green)' }}>{cal.greenDays} green</span> · <span style={{ color: 'var(--color-rose)' }}>{cal.redDays} red</span>
          {cal.best && <> · best {shortDate(cal.best.date)} <span style={{ color: 'var(--color-green)' }}>{money(cal.best.net, true)}</span></>}
          {cal.worst && <> · worst {shortDate(cal.worst.date)} <span style={{ color: 'var(--color-rose)' }}>{money(cal.worst.net, true)}</span></>}
        </p>
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.1fr)' }}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Week'].map((d) => (
          <p key={d} className="text-fine text-center uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>{narrow ? d.slice(0, 1) : d}</p>
        ))}
        {cal.weeks.map((w, wi) => (
          <Fragment key={wi}>
            {w.days.map((d) => (
              <div key={d.date} className="rounded-lg px-1 py-1.5 sm:px-2 sm:py-2 min-h-[44px] sm:min-h-[56px] flex flex-col justify-between"
                style={{ background: d.inMonth ? cellBg(d.net) : 'transparent', opacity: d.inMonth ? 1 : 0.35, border: '1px solid var(--color-border)' }}
                title={d.net == null ? d.date : `${longDate(d.date)}: ${money(d.net, true)}${d.trades ? ` · ${d.trades} trade${d.trades === 1 ? '' : 's'}` : ''}`}>
                <span className="text-fine tabular-nums" style={{ color: 'var(--color-text-muted)' }}>{d.dayOfMonth}</span>
                {d.net != null && d.inMonth && (
                  <span className="text-fine sm:text-xs font-semibold tabular-nums leading-tight" style={{ color: 'var(--color-text-primary)' }}>
                    {short(d.net)}
                    {!narrow && d.trades > 0 && <span className="block text-fine font-normal" style={{ color: 'var(--color-text-secondary)' }}>{d.trades} tr</span>}
                  </span>
                )}
              </div>
            ))}
            <div className="rounded-lg px-1 py-1.5 sm:px-2 sm:py-2 flex flex-col justify-between" style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)' }}>
              <span className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{w.trades ? `${w.trades} tr` : ''}</span>
              <span className="text-fine sm:text-xs font-bold tabular-nums" style={{ color: TONE[toneOf(w.total)] }}>{w.trades || w.total ? short(w.total) : '—'}</span>
            </div>
          </Fragment>
        ))}
      </div>
      <p className="mt-2 text-fine tabular-nums flex items-baseline justify-between" style={{ color: 'var(--color-text-muted)' }}>
        <span>Month</span>
        <span className="font-bold text-xs" style={{ color: TONE[toneOf(cal.total)] }}>{money(cal.total, true)}</span>
      </p>
    </div>
  );
}

/* ── Trade quality: the figures a trading journal keeps ── */
function TradeQualityStrip({ trades, daily }: { trades: ClosedTrade[]; daily: PortfolioDay[] }) {
  const q = tradeQuality(trades, daily);
  const m = (n: number | null, signed = false) => (n == null ? '—' : money(n, signed));
  const tiles: { label: string; value: string; sub: string; tone?: string }[] = [
    { label: 'Win rate', value: q.winRate == null ? '—' : `${q.winRate}%`, sub: `${q.wins} wins · ${q.losses} losses of ${q.trades}`, tone: q.winRate == null ? undefined : q.winRate >= 50 ? TONE.up : TONE.down },
    { label: 'Profit factor', value: q.profitFactor == null ? (q.grossWin > 0 ? '∞' : '—') : q.profitFactor.toFixed(2), sub: `won ${money(q.grossWin)} · lost ${money(q.grossLoss)}`, tone: q.profitFactor == null ? undefined : q.profitFactor >= 1 ? TONE.up : TONE.down },
    { label: 'Avg win / avg loss', value: `${m(q.avgWin)} / ${m(q.avgLoss)}`, sub: q.avgWin != null && q.avgLoss ? `${(q.avgWin / q.avgLoss).toFixed(2)}× payoff ratio` : 'per closed trade' },
    { label: 'Expectancy', value: m(q.expectancy, true), sub: 'Average result per trade', tone: q.expectancy == null ? undefined : TONE[toneOf(q.expectancy)] },
    { label: 'Avg hold', value: q.avgHoldDays == null ? '—' : q.avgHoldDays < 1 ? 'same day' : `${q.avgHoldDays} day${q.avgHoldDays === 1 ? '' : 's'}`, sub: `${q.longs} long · ${q.shorts} short` },
    { label: 'Green / red days', value: `${q.greenDays} / ${q.redDays}`, sub: q.greenDays + q.redDays ? `${Math.round((q.greenDays / (q.greenDays + q.redDays)) * 100)}% of active days positive` : 'No active days' },
    { label: 'Best day', value: q.bestDay ? money(q.bestDay.net, true) : '—', sub: q.bestDay ? longDate(q.bestDay.date) : 'No winning day', tone: q.bestDay ? TONE.up : undefined },
    { label: 'Worst day', value: q.worstDay ? money(q.worstDay.net, true) : '—', sub: q.worstDay ? longDate(q.worstDay.date) : 'No losing day', tone: q.worstDay ? TONE.down : undefined },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3" data-testid="investing-quality">
      {tiles.map((t) => <StatTile key={t.label} size="sm" tone="inset" label={t.label} value={t.value} sub={t.sub} valueTone={t.tone} />)}
    </div>
  );
}

/* ── P&L by symbol as horizontal bars (the table's top rows) ── */
const SYMBOL_BARS = 10;
function SymbolBars({ symbols }: { symbols: PortfolioSymbol[] }) {
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const data = useMemo(() => [...symbols].sort((a, b) => Math.abs(b.total) - Math.abs(a.total)).slice(0, SYMBOL_BARS).sort((a, b) => b.total - a.total), [symbols]);
  return (
    <div className="p-3 sm:p-4 h-full" style={panel} data-testid="investing-symbol-bars">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>P&L by symbol</p>
        {symbols.length > SYMBOL_BARS && <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>largest {SYMBOL_BARS} of {symbols.length}</p>}
      </div>
      {data.length === 0 ? (
        <p className="text-xs px-3 py-6 text-center" style={{ color: 'var(--color-text-muted)' }}>Nothing to chart for this period.</p>
      ) : (
        <div style={{ height: Math.max(140, 28 * data.length + 24) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid {...theme.grid} horizontal={false} />
              <XAxis type="number" {...theme.xAxis} tickFormatter={fmtAxis} />
              {/* The category axis names the tickers — the theme's yAxis default formats money. */}
              <YAxis type="category" dataKey="symbol" {...theme.yAxis} width={52} tickFormatter={(v) => String(v)} />
              <Tooltip {...theme.tooltip} formatter={(v) => [money(Number(v), true), 'Total']} />
              <ReferenceLine x={0} stroke="var(--color-border)" />
              <Bar dataKey="total" name="total" maxBarSize={18} radius={[0, 3, 3, 0]}>
                {data.map((s) => <Cell key={s.symbol} fill={s.total >= 0 ? c.green : c.rose} fillOpacity={0.85} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* ── Six KPI tiles on the shared StatTile ── */
function KpiTiles({ f, result }: { f: PeriodFigures; result: HoldingsResult | null }) {
  const tiles: KpiTile[] = kpiTiles(f, result?.totals ?? { value: null, invested: null, costBasis: 0, unrealized: null, unrealizedPct: null, cash: null, positions: 0, priced: 0, unknownCost: 0 }, result?.status ?? 'at_cost');
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3" data-testid="investing-tiles">
      {tiles.map((t) => (
        <StatTile key={t.label} size="sm" tone="inset" label={t.label} value={t.value} sub={t.sub}
          valueTone={t.tone === 'flat' ? undefined : TONE[t.tone]} loading={!result && t.label.startsWith('Unrealized')} />
      ))}
    </div>
  );
}

/* ── The accounts the project follows: status, value, P&L, Refresh / Move / Remove ── */
function AccountsPanel({ projectId, accounts, portfolio, selectedId, several, onSelect, refreshing, onRefresh, onChanged, onMoved, onRemoved }: {
  projectId: string; accounts: AccountHoldings[]; portfolio: AccountPortfolio[]; selectedId: string | null; several: boolean;
  onSelect: (id: string | null) => void; refreshing: string | null; onRefresh: (itemId: string) => void;
  onChanged: () => Promise<void>; onMoved: (target: { id: string; type: string }) => Promise<void>; onRemoved: () => Promise<void>;
}) {
  /* Until the holdings answer lands the portfolio's accounts stand in, so the panel never blinks away. */
  const rows: AccountHoldings[] = accounts.length ? accounts : portfolio.map((p) => ({
    account: { ...p.account, plaidItemId: null }, meta: p.meta as AccountHoldings['meta'], status: 'at_cost', reason: p.meta.provider === 'plaid' ? 'error' : 'manual',
    cash: null, positions: [], asOf: null, lastSync: null,
    totals: { value: null, invested: null, costBasis: 0, unrealized: null, unrealizedPct: null, cash: null, positions: 0, priced: 0, unknownCost: 0 },
  }));
  return (
    <div style={panel} data-testid="investing-accounts">
      <div className="px-4 pt-3 pb-1 flex items-baseline justify-between gap-3">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{rows.length === 1 ? 'Account' : `Accounts · ${rows.length}`}</p>
        {several && <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{selectedId ? 'Showing one account' : 'Tap an account to focus on it'}</p>}
      </div>
      {rows.map((h, i) => (
        <AccountRow key={h.account.id} projectId={projectId} h={h} p={portfolio.find((x) => x.account.id === h.account.id) ?? null}
          selected={selectedId === h.account.id} several={several} first={i === 0} loaded={accounts.length > 0}
          onSelect={() => onSelect(selectedId === h.account.id ? null : h.account.id)}
          refreshing={refreshing} onRefresh={onRefresh} onChanged={onChanged} onMoved={onMoved} onRemoved={onRemoved} />
      ))}
    </div>
  );
}

function AccountRow({ projectId, h, p, selected, several, first, loaded, onSelect, refreshing, onRefresh, onChanged, onMoved, onRemoved }: {
  projectId: string; h: AccountHoldings; p: AccountPortfolio | null; selected: boolean; several: boolean; first: boolean; loaded: boolean;
  onSelect: () => void; refreshing: string | null; onRefresh: (itemId: string) => void;
  onChanged: () => Promise<void>; onMoved: (target: { id: string; type: string }) => Promise<void>; onRemoved: () => Promise<void>;
}) {
  const [moving, setMoving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const status = accountStatusLine(h);
  const statusColor = status.kind === 'live' ? 'var(--color-green)' : status.kind === 'stale' ? 'var(--color-amber)' : 'var(--color-text-muted)';
  const gain = p?.period.gain ?? null;
  const itemId = h.account.plaidItemId;
  const busy = !!refreshing && (refreshing === 'all' || refreshing === itemId);
  return (
    <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3" data-testid="investing-account-row" aria-current={selected ? 'true' : undefined}
      style={{ borderTop: first ? '1px solid var(--color-border)' : '1px solid color-mix(in srgb, var(--color-text-primary) 6%, transparent)', background: selected ? 'color-mix(in srgb, var(--color-primary) 7%, transparent)' : undefined }}>
      <button type="button" onClick={onSelect} disabled={!several} className="flex items-center gap-3 min-w-0 flex-1 text-left" aria-pressed={several ? selected : undefined}
        style={{ cursor: several ? 'pointer' : 'default' }}>
        <AccountLogo bankName={h.account.bankName} />
        <div className="min-w-0">
          <p className="text-sm font-bold truncate" style={{ color: 'var(--color-text-primary)' }}>{h.account.bankName} <span style={{ color: 'var(--color-text-muted)' }}>· {h.account.accountName}</span></p>
          <p className="text-fine truncate" style={{ color: loaded ? statusColor : 'var(--color-text-muted)' }}>{loaded ? status.text : 'Checking the connection…'}</p>
        </div>
      </button>
      <div className="flex items-center gap-4 sm:gap-6 justify-between lg:justify-end flex-wrap">
        <div className="text-right">
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>Value</p>
          <p className="text-sm font-bold tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{p && p.period.endValue != null ? money(p.period.endValue) : '—'}</p>
          <p className="text-fine tabular-nums" style={{ color: TONE[toneOf(gain)] }}>{gain == null ? 'gain n/a yet' : `${money(gain, true)} this period`}</p>
        </div>
        <div className="text-right">
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>Unrealized</p>
          <p className="text-sm font-bold tabular-nums" style={{ color: TONE[toneOf(h.totals.unrealized)] }}>{h.totals.unrealized == null ? '—' : money(h.totals.unrealized, true)}</p>
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{h.totals.positions} position{h.totals.positions === 1 ? '' : 's'}{h.cash != null ? ` · cash ${money(h.cash)}` : ''}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {itemId
            ? <button type="button" onClick={() => onRefresh(itemId)} disabled={!!refreshing} className={`${ghostBtn} inline-flex items-center gap-1.5`} style={ghostStyle} title="Sync this bank and reload"><RefreshIcon spinning={busy} />{busy ? 'Updating…' : 'Refresh'}</button>
            : <a href="/settings?tab=banks" className={ghostBtn} style={ghostStyle}>Update balance</a>}
          <button type="button" onClick={() => setMoving(true)} className={ghostBtn} style={{ color: 'var(--color-primary)', border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)' }}>Move to…</button>
          <button type="button" onClick={() => setRemoving(true)} className={ghostBtn} style={{ color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>Remove</button>
        </div>
      </div>
      {moving && <MoveAccountModal projectId={projectId} account={h.account} onClose={() => setMoving(false)} onMoved={async (t) => { await onChanged(); await onMoved(t); }} />}
      {removing && <RemoveAccountModal projectId={projectId} account={h.account} onClose={() => setRemoving(false)} onRemoved={onRemoved} />}
    </div>
  );
}

function AccountLogo({ bankName }: { bankName: string }) {
  const bank = BANKS.find((b) => b.name === bankName);
  if (bank) return <BankLogo bank={bank} size={36} radius={10} className="shrink-0" />;
  return (
    <div className="w-9 h-9 rounded-[10px] flex items-center justify-center text-sm font-bold shrink-0" aria-hidden="true"
      style={{ background: 'color-mix(in srgb, var(--color-primary) 16%, transparent)', color: 'var(--color-primary)' }}>
      {bankName.slice(0, 1).toUpperCase()}
    </div>
  );
}

/* ── Value over time ── */
function ValueChart({ series }: { series: SeriesPoint[] }) {
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const narrow = useNarrowScreen();
  return (
    <div className="p-3 sm:p-4 h-full" style={panel} data-testid="investing-value-chart">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Account value over time</p>
        {series.length > 0 && <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>recorded since {longDate(series[0].date)}</p>}
      </div>
      {series.length < 2 ? (
        <p className="text-xs px-3 py-6 text-center" style={{ color: 'var(--color-text-muted)' }}>
          {series.length === 0 ? 'The value is recorded from today on; the curve appears once two days are known.' : 'One point so far — the curve starts drawing from next month.'}
        </p>
      ) : (
        <div style={{ height: narrow ? 160 : 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="investing-value" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={c.green} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={c.green} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid {...theme.grid} />
              <XAxis dataKey="date" {...theme.xAxis} tickFormatter={shortDate} minTickGap={24} />
              <YAxis {...theme.yAxis} domain={['auto', 'auto']} />
              <Tooltip {...theme.tooltip} labelFormatter={(d) => longDate(String(d))} formatter={(v) => [money(Number(v)), 'Value']} />
              <Area type="monotone" dataKey="value" name="Value" stroke={c.green} strokeWidth={2} fill="url(#investing-value)" dot={series.length <= 14} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* ── Allocation donut: the largest positions, Other, Cash ── */
function Allocation({ result }: { result: HoldingsResult | null }) {
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const slices = result ? allocationSlices(result.positions, result.cash, 5) : [];
  const palette = [c.green, c.sky, c.orange, c.amber, c.violet];
  const colorOf = (key: string, i: number) => key === 'cash' ? 'var(--color-text-muted)' : key === 'other' ? 'color-mix(in srgb, var(--color-text-muted) 55%, transparent)' : palette[i % palette.length];
  const live = result?.status === 'live';
  return (
    <div className="p-3 sm:p-4 h-full flex flex-col" style={panel} data-testid="investing-allocation">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Allocation</p>
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{!result ? '' : live ? 'by value today' : 'by cost'}</p>
      </div>
      {slices.length === 0 ? (
        <p className="text-xs px-3 py-6 text-center" style={{ color: 'var(--color-text-muted)' }}>{result ? 'Nothing held right now.' : 'Loading positions…'}</p>
      ) : (
        <div className="flex items-center gap-3 flex-1 min-h-0">
          <div className="shrink-0" style={{ width: 150, height: 150 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={slices} dataKey="value" nameKey="label" innerRadius={48} outerRadius={70} paddingAngle={2} cornerRadius={4} strokeWidth={0}>
                  {slices.map((s, i) => <Cell key={s.key} fill={colorOf(s.key, i)} />)}
                </Pie>
                <Tooltip {...theme.tooltip} formatter={(v: unknown, name: unknown) => [money(Number(v)), String(name)]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex-1 min-w-0 flex flex-col gap-1.5">
            {slices.map((s, i) => (
              <li key={s.key} className="flex items-center gap-2 text-xs min-w-0">
                <span className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colorOf(s.key, i) }} aria-hidden="true" />
                <span className="font-semibold truncate" style={{ color: 'var(--color-text-primary)' }}>{s.label}{s.count ? <span className="font-normal" style={{ color: 'var(--color-text-muted)' }}> · {s.count} more</span> : null}</span>
                <span className="ml-auto tabular-nums shrink-0" style={{ color: 'var(--color-text-secondary)' }}>{s.pct.toFixed(1)}%</span>
                <span className="tabular-nums shrink-0 hidden sm:inline w-20 text-right" style={{ color: 'var(--color-text-muted)' }}>{money(s.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ── Positions: every holding priced by the broker, or at cost ── */
function Positions({ result, withAccount }: { result: HoldingsResult | null; withAccount: boolean }) {
  const live = result?.status === 'live';
  const rows: HoldingRow[] = result ? [...result.positions].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || (b.costBasis ?? 0) - (a.costBasis ?? 0)) : [];
  const t = result?.totals;
  const th = 'py-1.5 pr-3 font-semibold';
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-holdings">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Positions{live ? '' : ' · at cost'}</p>
        {t && (
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
            {t.positions} position{t.positions === 1 ? '' : 's'}{t.value != null ? ` · ${money(t.invested ?? 0)} invested` : t.costBasis ? ` · ${money(t.costBasis)} at cost` : ''}
          </p>
        )}
      </div>
      {!result ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>Loading positions…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>{live ? 'No open positions — the account holds only cash.' : 'No open positions in Cofre\'s history.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <thead>
              <tr className="text-left text-fine uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                <th className={th}>Symbol</th>
                {withAccount && <th className={`${th} hidden md:table-cell`}>Account</th>}
                <th className={`${th} text-right hidden sm:table-cell`}>Qty</th>
                <th className={`${th} text-right hidden sm:table-cell`}>Price</th>
                <th className={`${th} text-right`}>{live ? 'Value' : 'Cost'}</th>
                {live && <th className={`${th} text-right hidden sm:table-cell`}>Cost</th>}
                <th className={`${th} text-right`}>P&L</th>
                <th className={`${th} text-right hidden md:table-cell`} style={{ width: 120 }}>Weight</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={`${h.account ?? ''}${h.symbol}${h.quantity < 0 ? 's' : ''}`} style={{ borderTop: '1px solid var(--color-border)' }}>
                  <td className="py-2 pr-3">
                    <span className="font-bold" style={{ color: 'var(--color-text-primary)' }}>{h.symbol}</span>
                    {h.quantity < 0 && <span className="ml-1.5 text-fine font-semibold" style={{ color: 'var(--color-rose)' }}>short</span>}
                    {h.name && h.name !== h.symbol && <span className="hidden sm:block text-fine truncate max-w-[200px]" style={{ color: 'var(--color-text-muted)' }}>{h.name}</span>}
                    <span className="block sm:hidden text-fine" style={{ color: 'var(--color-text-muted)' }}>{qtyLabel(h.quantity)}{h.price != null ? ` · ${money(h.price)}` : ''}</span>
                    {withAccount && h.account && <span className="block text-fine md:hidden" style={{ color: 'var(--color-text-muted)' }}>{h.account}</span>}
                  </td>
                  {withAccount && <td className="py-2 pr-3 hidden md:table-cell">{h.account}</td>}
                  <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{qtyLabel(h.quantity, false)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{h.price == null ? '—' : money(h.price)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{live ? (h.value == null ? '—' : money(h.value)) : (h.costBasis == null ? '—' : money(h.costBasis))}</td>
                  {live && <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell" title={h.costSource === 'cofre' ? 'Cost from Cofre\'s trade history' : undefined}>{h.costBasis == null ? '—' : money(h.costBasis)}{h.costSource === 'cofre' && <span aria-hidden="true">*</span>}</td>}
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {h.unrealized == null ? <span style={{ color: 'var(--color-text-muted)' }}>—</span> : (
                      <><span className="font-semibold" style={{ color: TONE[toneOf(h.unrealized)] }}>{money(h.unrealized, true)}</span>{h.unrealizedPct != null && <span className="block text-fine" style={{ color: TONE[toneOf(h.unrealized)] }}>{signedPct(h.unrealizedPct)}</span>}</>
                    )}
                  </td>
                  <td className="py-2 text-right hidden md:table-cell">
                    <div className="flex items-center gap-2 justify-end">
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ width: 64, background: 'color-mix(in srgb, var(--color-text-primary) 8%, transparent)' }} aria-hidden="true">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(100, h.weight)}%`, background: 'var(--color-sky)' }} />
                      </div>
                      <span className="tabular-nums w-10" style={{ color: 'var(--color-text-secondary)' }}>{h.weight.toFixed(1)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
              {live && result.cash != null && result.cash > 0 && (
                <tr style={{ borderTop: '1px solid var(--color-border)' }}>
                  <td className="py-2 pr-3"><span className="font-bold" style={{ color: 'var(--color-text-primary)' }}>Cash</span><span className="block text-fine" style={{ color: 'var(--color-text-muted)' }}>Sweep & money market</span></td>
                  {withAccount && <td className="hidden md:table-cell" />}
                  <td className="hidden sm:table-cell" /><td className="hidden sm:table-cell" />
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{money(result.cash)}</td>
                  <td className="hidden sm:table-cell" /><td />
                  <td className="py-2 text-right tabular-nums hidden md:table-cell" style={{ color: 'var(--color-text-secondary)' }}>{t && t.value ? `${((result.cash / t.value) * 100).toFixed(1)}%` : ''}</td>
                </tr>
              )}
            </tbody>
            {t && (
              <tfoot>
                <tr className="font-semibold" style={{ borderTop: '2px solid var(--color-border)', color: 'var(--color-text-primary)' }}>
                  <td className="py-2 pr-3">Total</td>
                  {withAccount && <td className="hidden md:table-cell" />}
                  <td className="hidden sm:table-cell" /><td className="hidden sm:table-cell" />
                  <td className="py-2 pr-3 text-right tabular-nums">{live ? money(t.value ?? 0) : money(t.costBasis)}</td>
                  {live && <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{money(t.costBasis)}</td>}
                  <td className="py-2 pr-3 text-right tabular-nums" style={{ color: TONE[toneOf(t.unrealized)] }}>{t.unrealized == null ? '—' : <>{money(t.unrealized, true)}{t.unrealizedPct != null && <span className="block text-fine">{signedPct(t.unrealizedPct)}</span>}</>}</td>
                  <td className="hidden md:table-cell" />
                </tr>
              </tfoot>
            )}
          </table>
          <p className="text-fine mt-2 leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            {live
              ? `Prices and values come from the broker${rows.some((h) => h.costSource === 'cofre') ? '; * cost from Cofre\'s trade history where the broker reports none' : ''}.${t?.unknownCost ? ` ${t.unknownCost} position${t.unknownCost === 1 ? ' has' : 's have'} no cost on record (bought before Cofre's history), so its P&L is left out of the total.` : ''}`
              : 'Current prices are not available for this account, so holdings show what you paid; the account value above comes from the balance.'}
          </p>
        </div>
      )}
    </div>
  );
}

/* ── Results by symbol in the period: what each ticker made or lost — its closed
      trades, the dividends / interest it paid and the fees filed under it — with a
      summary line and a totals row. Follows the period picker, unlike the trading
      view's whole-history list. ── */
const SYMBOLS_SHOWN = 15;
function BySymbol({ symbols }: { symbols: PortfolioSymbol[] }) {
  const [all, setAll] = useState(false);
  const totals = symbolTotals(symbols);
  const rows = all ? symbols : symbols.slice(0, SYMBOLS_SHOWN);
  const th = 'py-1.5 pr-3 font-semibold';
  const num = (n: number, signed = true) => <span className="font-semibold" style={{ color: TONE[toneOf(n)] }}>{money(n, signed)}</span>;
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-symbols">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>By symbol</p>
        {totals.count > 0 && (
          <p className="text-fine tabular-nums" style={{ color: 'var(--color-text-muted)' }} data-testid="investing-symbols-summary">
            {totals.count} symbol{totals.count === 1 ? '' : 's'} · <span style={{ color: 'var(--color-green)' }}>{totals.winners} up</span> · <span style={{ color: 'var(--color-rose)' }}>{totals.losers} down</span>
            {totals.best && <> · best {totals.best.symbol} <span style={{ color: 'var(--color-green)' }}>{money(totals.best.total, true)}</span></>}
            {totals.worst && <> · worst {totals.worst.symbol} <span style={{ color: 'var(--color-rose)' }}>{money(totals.worst.total, true)}</span></>}
          </p>
        )}
      </div>
      {symbols.length === 0 ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>Nothing was closed or paid out in this period. Open positions show under Positions.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <thead>
              <tr className="text-left text-fine uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                <th className={th}>Symbol</th>
                <th className={`${th} text-right`}>Trades</th>
                <th className={`${th} text-right hidden sm:table-cell`}>Win rate</th>
                <th className={`${th} text-right hidden sm:table-cell`}>Realized</th>
                <th className={`${th} text-right hidden md:table-cell`}>Dividends</th>
                <th className={`${th} text-right hidden md:table-cell`}>Fees</th>
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const rate = symbolWinRate(s);
                return (
                  <tr key={s.symbol} style={{ borderTop: '1px solid var(--color-border)' }} data-testid="investing-symbol-row">
                    <td className="py-2 pr-3">
                      <span className="font-bold" style={{ color: 'var(--color-text-primary)' }}>{s.symbol}</span>
                      <span className="block sm:hidden text-fine" style={{ color: 'var(--color-text-muted)' }}>
                        {s.trades > 0 ? `${s.wins}W · ${s.losses}L` : 'no trades'}{s.income !== 0 && ` · ${money(s.income)} paid`}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{s.trades}</td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{rate == null ? '—' : `${rate}%`}</td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{s.trades === 0 ? '—' : num(s.realized)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden md:table-cell">{s.income === 0 ? '—' : money(s.income)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden md:table-cell">{s.fees === 0 ? '—' : money(s.fees)}</td>
                    <td className="py-2 text-right tabular-nums">{num(s.total)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold" style={{ borderTop: '2px solid var(--color-border)', color: 'var(--color-text-primary)' }} data-testid="investing-symbols-total">
                <td className="py-2 pr-3">Total</td>
                <td className="py-2 pr-3 text-right tabular-nums">{totals.trades}</td>
                <td className="py-2 pr-3 text-right hidden sm:table-cell" />
                <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{num(totals.realized)}</td>
                <td className="py-2 pr-3 text-right tabular-nums hidden md:table-cell">{money(totals.income)}</td>
                <td className="py-2 pr-3 text-right tabular-nums hidden md:table-cell">{money(totals.fees)}</td>
                <td className="py-2 text-right tabular-nums">{num(totals.total)}</td>
              </tr>
            </tfoot>
          </table>
          {symbols.length > SYMBOLS_SHOWN && !all && (
            <button type="button" onClick={() => setAll(true)} className="mt-2 text-fine font-semibold px-3 py-1.5 rounded-lg" style={{ color: 'var(--color-primary)', background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)' }}>
              Show all {symbols.length} symbols
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Closed trades in the period: every exit the engine matched to a purchase,
      filterable to winners or losers, with the period's net, win rate, best and worst ── */
const heldDays = (t: ClosedTrade) => (t.opened ? Math.max(0, Math.round((Date.parse(`${t.date}T12:00:00`) - Date.parse(`${t.opened}T12:00:00`)) / 86400000)) : null);
const TRADES_SHOWN = 25;
function ClosedTrades({ trades, withAccount }: { trades: ClosedTrade[]; withAccount: boolean }) {
  const [filter, setFilter] = useState<TradeFilter>('all');
  const [all, setAll] = useState(false);
  const stats = tradeStats(trades);
  const shown = filterTrades(trades, filter);
  const rows = all ? shown : shown.slice(0, TRADES_SHOWN);
  const th = 'py-1.5 pr-3 font-semibold';
  const tabs = tradeFilterTabs(trades).map((t) => ({ id: t.id, label: t.label, count: t.count, tone: t.id === 'wins' ? 'green' as const : t.id === 'losses' ? 'rose' as const : undefined }));
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-trades">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <div className="flex items-center gap-3 flex-wrap">
          <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Closed trades</p>
          {trades.length > 0 && <StretchTabs items={tabs} value={filter} onChange={(f) => { setFilter(f); setAll(false); }} size="xs" role="radiogroup" ariaLabel="Which trades" />}
        </div>
        {stats.count > 0 && (
          <p className="text-fine tabular-nums" style={{ color: 'var(--color-text-muted)' }} data-testid="investing-trades-summary">
            Net <span className="font-semibold" style={{ color: TONE[toneOf(stats.pnl)] }}>{money(stats.pnl, true)}</span>
            {stats.winRate != null && <> · win rate {stats.winRate}%</>}
            {stats.best && <> · best <span style={{ color: 'var(--color-green)' }}>{money(stats.best.pnl, true)}</span></>}
            {stats.worst && <> · worst <span style={{ color: 'var(--color-rose)' }}>{money(stats.worst.pnl, true)}</span></>}
          </p>
        )}
      </div>
      {trades.length === 0 ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>No trades were closed in this period. Buys that are still open show under Positions.</p>
      ) : shown.length === 0 ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>{filter === 'wins' ? 'No winning trades in this period.' : 'No losing trades in this period.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <thead>
              <tr className="text-left text-fine uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                <th className={th}>Symbol</th>
                {withAccount && <th className={`${th} hidden md:table-cell`}>Account</th>}
                <th className={`${th} hidden sm:table-cell`}>Opened → closed</th>
                <th className={`${th} text-right hidden sm:table-cell`}>Qty</th>
                <th className={`${th} text-right hidden md:table-cell`}>Entry → exit</th>
                <th className={`${th} text-right`}>P&L</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, i) => {
                const pct = tradePct(t);
                const days = heldDays(t);
                return (
                  <tr key={`${t.account ?? ''}${t.symbol}${t.date}${i}`} style={{ borderTop: '1px solid var(--color-border)' }}>
                    <td className="py-2 pr-3">
                      <span className="font-bold" style={{ color: 'var(--color-text-primary)' }}>{t.symbol}</span>
                      {t.side === 'short' && <span className="ml-1.5 text-fine font-semibold" style={{ color: 'var(--color-rose)' }}>short</span>}
                      <span className="block sm:hidden text-fine" style={{ color: 'var(--color-text-muted)' }}>closed {shortDate(t.date)} · {qtyLabel(t.quantity)}</span>
                      {withAccount && t.account && <span className="block text-fine md:hidden" style={{ color: 'var(--color-text-muted)' }}>{t.account}</span>}
                    </td>
                    {withAccount && <td className="py-2 pr-3 hidden md:table-cell">{t.account}</td>}
                    <td className="py-2 pr-3 hidden sm:table-cell tabular-nums">
                      {t.opened ? `${shortDate(t.opened)} → ` : ''}{shortDate(t.date)}
                      {days != null && <span className="block text-fine" style={{ color: 'var(--color-text-muted)' }}>{days === 0 ? 'same day' : `${days} day${days === 1 ? '' : 's'}`}</span>}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{qtyLabel(t.quantity, false)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums hidden md:table-cell">{money(t.entry)} → {money(t.exit)}</td>
                    <td className="py-2 text-right tabular-nums">
                      <span className="font-semibold" style={{ color: TONE[toneOf(t.pnl)] }}>{money(t.pnl, true)}</span>
                      {pct != null && <span className="block text-fine" style={{ color: TONE[toneOf(t.pnl)] }}>{signedPct(pct)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length > TRADES_SHOWN && !all && (
            <button type="button" onClick={() => setAll(true)} className="mt-2 text-fine font-semibold px-3 py-1.5 rounded-lg" style={{ color: 'var(--color-primary)', background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)' }}>
              Show all {shown.length} trades
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Paired bars: what you added vs took out, by month ── */
function FlowsByMonth({ months }: { months: PortfolioMonth[] }) {
  const narrow = useNarrowScreen();
  const shown = months.slice(narrow ? -6 : -12);
  const max = Math.max(1, ...shown.flatMap((m) => [m.in, m.out]));
  const totalIn = shown.reduce((s, m) => s + m.in, 0), totalOut = shown.reduce((s, m) => s + m.out, 0);
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-flows">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Added & taken out by month</p>
        <div className="flex items-center gap-3 text-fine" style={{ color: 'var(--color-text-muted)' }}>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--color-sky)' }} />added {money(totalIn)}</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--color-orange)' }} />taken out {money(totalOut)}</span>
        </div>
      </div>
      {totalIn === 0 && totalOut === 0
        ? <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>No deposits or withdrawals in this period.</p>
        : <Bars months={shown} max={max} series={[{ key: 'in', color: 'var(--color-sky)', label: 'added' }, { key: 'out', color: 'var(--color-orange)', label: 'taken out' }]} />}
    </div>
  );
}

/* ── Dividends & interest by month ── */
function IncomeByMonth({ months }: { months: PortfolioMonth[] }) {
  const narrow = useNarrowScreen();
  const shown = months.slice(narrow ? -6 : -12);
  const max = Math.max(1, ...shown.map((m) => m.income));
  const total = shown.reduce((s, m) => s + m.income, 0);
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-income">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Dividends & interest by month</p>
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{money(total)} in {shown.length} month{shown.length === 1 ? '' : 's'}</p>
      </div>
      {total === 0
        ? <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>Nothing paid out in this period.</p>
        : <Bars months={shown} max={max} series={[{ key: 'income', color: 'var(--color-green)', label: 'paid' }]} />}
    </div>
  );
}

function Bars({ months, max, series }: { months: PortfolioMonth[]; max: number; series: { key: 'in' | 'out' | 'income'; color: string; label: string }[] }) {
  const H = 110;
  const w = series.length === 1 ? '56%' : '38%';
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
      {months.map((m) => {
        const any = series.some((s) => m[s.key] > 0);
        return (
          <div key={m.month} className="flex flex-col items-center gap-1 min-w-0">
            <div className="w-full flex items-end justify-center gap-0.5" style={{ height: H }} title={`${shortMonth(m.month)}: ${series.map((s) => `${s.label} ${money(m[s.key])}`).join(' · ')}`}>
              {series.map((s) => <div key={s.key} className="rounded-t" style={{ width: w, height: `${(m[s.key] / max) * 100}%`, background: s.color, opacity: 0.85 }} />)}
            </div>
            <span className="text-fine" style={{ color: any ? 'var(--color-text-secondary)' : 'var(--color-text-muted)' }}>{shortMonth(m.month)}</span>
          </div>
        );
      })}
    </div>
  );
}
