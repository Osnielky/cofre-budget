'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { StretchTabs } from '@/components/ui/StretchTabs';
import { useThemeColors } from '@/components/ThemeProvider';
import { makeChartTheme } from '@/components/dashboard/chartTheme';
import { useNarrowScreen } from '@/hooks/useNarrowScreen';
import { PERIOD_TABS, headlineLines, periodCaption, tileTone, unknownBasisNotice, type AccountPortfolio, type Holding, type PeriodFigures, type PortfolioMonth, type PortfolioPeriod, type ProjectPortfolio, type SeriesPoint } from '@/lib/projects/investing';
import { money, panel } from '../TradingPerformance';
import MoveAccountModal from '../MoveAccountModal';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';
const shortMonth = (key: string) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(key.slice(5, 7)) - 1];
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const TONE = { up: 'var(--color-green)', down: 'var(--color-rose)', flat: 'var(--color-text-primary)' } as const;
const eyebrow = 'text-fine font-semibold uppercase tracking-wider';

/* The Investing project: value growth of the accounts it follows. Fetches
   /investments/portfolio once per project + period and after any change. */
export default function InvestingSection({ project, accountId, onSelectAccount, onProjectChanged, onEditProject, onMoved, refreshKey = 0 }: {
  project: { id: string; name: string }; accountId: string | null; onSelectAccount: (id: string | null) => void;
  onProjectChanged: () => Promise<void>; onEditProject: () => void; onMoved: (target: { id: string; type: string }) => Promise<void>; refreshKey?: number;
}) {
  const [period, setPeriod] = useState<PortfolioPeriod>('ytd');
  const [data, setData] = useState<ProjectPortfolio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const id = ++latest.current;
    setError(null);
    try {
      const r = await fetch(`${API}/investments/portfolio?projectId=${encodeURIComponent(project.id)}&period=${period}`, { credentials: 'include' });
      if (!r.ok) throw new Error(`${r.status}`);
      const json = await r.json();
      if (id === latest.current) setData(json);
    } catch { if (id === latest.current) setError('Could not load the portfolio'); }
  }, [project.id, period]);
  useEffect(() => { setData(null); }, [project.id]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const current = data && accountId ? data.accounts.find((a) => a.account.id === accountId) ?? null : null;
  useEffect(() => { if (data && accountId && !current) onSelectAccount(null); }, [data, accountId, current, onSelectAccount]);

  if (error && !data) return <p className="text-xs" style={{ color: 'var(--color-text-muted)' }} role="alert">{error}.</p>;
  if (!data) return <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Loading portfolio…</p>;

  if (data.accounts.length === 0) {
    return (
      <div className="px-4 py-8 text-center rounded-xl flex flex-col items-center gap-2" style={{ border: '1px dashed var(--color-border)' }} data-testid="investing-empty">
        <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>No account followed yet</p>
        <p className="text-xs max-w-md" style={{ color: 'var(--color-text-secondary)' }}>Pick the brokerage or IRA this project tracks and Cofre reads its value, deposits and gains from the account's own activity. Nothing to categorize.</p>
        <button type="button" onClick={onEditProject} className="mt-1 px-3 py-1.5 text-xs font-semibold rounded-lg text-white btn-gold">Choose accounts</button>
      </div>
    );
  }

  const several = data.accounts.length > 1;
  const view = current ?? null;
  const figures: PeriodFigures = view ? view.period : data.combined.period;
  const series = view ? view.series : data.combined.series;
  const byMonth = view ? view.byMonth : data.combined.byMonth;
  const holdings: Holding[] = view ? view.holdings : data.accounts.flatMap((a) => a.holdings.map((h) => ({ ...h, account: several ? a.account.bankName : undefined })));
  const unknownSymbols = view ? view.unknownBasisSymbols : [...new Set(data.accounts.flatMap((a) => a.unknownBasisSymbols))];
  const notice = unknownBasisNotice(unknownSymbols, figures.unknownBasisProceeds);

  return (
    <section className="flex flex-col gap-4" data-testid="investing-section">
      {error && <p className="text-xs" style={{ color: 'var(--color-text-muted)' }} role="alert">{error}.</p>}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <StretchTabs items={PERIOD_TABS} value={period} onChange={setPeriod} size="sm" ariaLabel="Period" />
        {several && (
          <StretchTabs size="sm" ariaLabel="Account"
            items={[{ id: 'all', label: 'All accounts' }, ...data.accounts.map((a) => ({ id: a.account.id, label: a.account.bankName }))]}
            value={accountId ?? 'all'} onChange={(id) => onSelectAccount(id === 'all' ? null : id)} />
        )}
      </div>

      {view && <InvestingAccountHeader projectId={project.id} account={view} onChanged={onProjectChanged} onMoved={onMoved} onRemoved={async () => { await onProjectChanged(); onSelectAccount(null); }} />}

      <HeadlineBlock f={figures} />
      <BreakdownTiles f={figures} />
      <ValueChart series={series} />
      <div className="grid gap-4 xl:grid-cols-2">
        <FlowsByMonth months={byMonth} />
        <IncomeByMonth months={byMonth} />
      </div>
      <Holdings holdings={holdings} />
      {notice && (
        <p className="text-xs leading-relaxed px-3.5 py-3 rounded-xl" data-testid="unknown-basis-notice"
          style={{ background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--color-amber) 30%, transparent)', color: 'var(--color-text-secondary)' }}>
          {notice}
        </p>
      )}
    </section>
  );
}

/* ── Account header: connection, sync hint, move, remove ── */
function InvestingAccountHeader({ projectId, account, onChanged, onMoved, onRemoved }: {
  projectId: string; account: AccountPortfolio; onChanged: () => Promise<void>; onMoved: (target: { id: string; type: string }) => Promise<void>; onRemoved: () => Promise<void>;
}) {
  const [moving, setMoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connected = account.meta.provider === 'plaid';
  async function remove() {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`${API}/projects/${projectId}/accounts/${account.account.id}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) throw new Error('Could not remove the account');
      await onRemoved();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Could not remove the account'); }
    finally { setBusy(false); }
  }
  return (
    <div className="p-4 flex items-start justify-between gap-3 flex-wrap" style={panel} data-testid="investing-account-header">
      <div className="min-w-0">
        <h3 className="text-base font-bold truncate" style={{ color: 'var(--color-text-primary)' }}>{account.account.bankName} · {account.account.accountName}</h3>
        <p className="text-fine mt-1" style={{ color: 'var(--color-text-muted)' }}>{connected ? 'Connected · balance and activity sync from the bank' : 'Not connected · update the balance in Settings → Bank Accounts'}</p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {connected && <a href="/settings?tab=banks" className="text-fine font-semibold px-2.5 py-1.5 rounded-lg" style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Sync in Settings</a>}
        <button type="button" onClick={() => setMoving(true)} className="text-fine font-semibold px-2.5 py-1.5 rounded-lg" style={{ color: 'var(--color-primary)', border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)' }}>Move to…</button>
        {!confirmRemove
          ? <button type="button" onClick={() => setConfirmRemove(true)} className="text-fine font-semibold px-2.5 py-1.5 rounded-lg" style={{ color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>Remove from project</button>
          : <button type="button" disabled={busy} onClick={remove} className="text-fine font-semibold px-2.5 py-1.5 rounded-lg" style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)' }}>Confirm remove (the account stays in Settings)</button>}
      </div>
      {error && <p className="text-xs basis-full" style={{ color: 'var(--color-rose)' }}>{error}</p>}
      {moving && <MoveAccountModal projectId={projectId} account={account.account} onClose={() => setMoving(false)} onMoved={async (t) => { await onChanged(); await onMoved(t); }} />}
    </div>
  );
}

/* ── Headline: three lines read top to bottom ── */
function HeadlineBlock({ f }: { f: PeriodFigures }) {
  const lines = headlineLines(f);
  return (
    <div className="p-4 sm:p-5 flex flex-col gap-3" style={panel} data-testid="investing-headline">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{lines.value.label}</p>
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{periodCaption(f)}</p>
      </div>
      <p className="flex items-baseline gap-2 flex-wrap" style={{ color: 'var(--color-text-primary)' }}>
        {lines.value.from != null && <><span className="text-lg sm:text-xl font-semibold tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{lines.value.from}</span><span style={{ color: 'var(--color-text-muted)' }}>→</span></>}
        <span className="text-2xl sm:text-3xl font-bold tabular-nums">{lines.value.to}</span>
        {lines.value.from == null && <span className="text-fine" style={{ color: 'var(--color-text-muted)' }}>today</span>}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 pt-3" style={{ borderTop: '1px solid var(--color-border)' }}>
        <div>
          <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{lines.moved.label}</p>
          <p className="text-lg font-bold tabular-nums mt-0.5" style={{ color: 'var(--color-text-primary)' }}>{lines.moved.value}</p>
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{lines.moved.detail} · your own money, not a gain</p>
        </div>
        <div>
          <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{lines.result.label}</p>
          <p className="text-lg font-bold tabular-nums mt-0.5 flex items-baseline gap-2" style={{ color: TONE[lines.result.tone] }}>
            {lines.result.value}
            {lines.result.pct && <span className="text-xs font-semibold">{lines.result.pct}</span>}
          </p>
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{lines.result.note ?? 'End value − start value − what you added'}</p>
        </div>
      </div>
    </div>
  );
}

/* ── Breakdown tiles: where the gain came from ── */
function BreakdownTiles({ f }: { f: PeriodFigures }) {
  const tiles: { label: string; value: number | null; help: string; kind?: 'cost' }[] = [
    { label: 'Realized', value: f.realized, help: 'Closed trades: sold for more or less than bought' },
    { label: 'Dividends & interest', value: f.income, help: 'Paid into the account as cash' },
    { label: 'Fees', value: f.fees, help: 'Account, margin and misc. fees', kind: 'cost' },
    { label: 'Unrealized', value: f.unrealized, help: f.unrealized == null ? 'Needs a start value for the period' : 'Positions still held: the rest of the gain' },
  ];
  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3" data-testid="investing-tiles">
      {tiles.map((t) => (
        <div key={t.label} className="p-3 sm:p-4" style={panel}>
          <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>{t.label}</p>
          <p className="text-base sm:text-lg font-bold tabular-nums mt-1" style={{ color: tileTone(t.value, t.kind) }}>
            {t.value == null ? '—' : t.kind === 'cost' ? (t.value ? `-${money(t.value)}` : money(0)) : money(t.value, true)}
          </p>
          <p className="text-fine mt-0.5 leading-snug" style={{ color: 'var(--color-text-muted)' }}>{t.help}</p>
        </div>
      ))}
    </div>
  );
}

/* ── Value over time ── */
function ValueChart({ series }: { series: SeriesPoint[] }) {
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const narrow = useNarrowScreen();
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-value-chart">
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
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{money(total)} in {shown.length} months</p>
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

/* ── Holdings: open positions at cost ── */
function Holdings({ holdings }: { holdings: Holding[] }) {
  const sorted = [...holdings].sort((a, b) => b.costBasis - a.costBasis);
  const total = sorted.reduce((s, h) => s + h.costBasis, 0);
  const withAccount = sorted.some((h) => h.account);
  return (
    <div className="p-3 sm:p-4" style={panel} data-testid="investing-holdings">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
        <p className={eyebrow} style={{ color: 'var(--color-text-muted)' }}>Holdings · at cost</p>
        <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>{sorted.length ? `${sorted.length} position${sorted.length === 1 ? '' : 's'} · ${money(total)} invested` : ''}</p>
      </div>
      {sorted.length === 0 ? (
        <p className="text-xs px-3 py-5 text-center" style={{ color: 'var(--color-text-muted)' }}>No open positions in Cofre's history.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <thead>
              <tr className="text-left text-fine uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                <th className="py-1.5 pr-3 font-semibold">Symbol</th>
                {withAccount && <th className="py-1.5 pr-3 font-semibold">Account</th>}
                <th className="py-1.5 pr-3 font-semibold text-right">Qty</th>
                <th className="py-1.5 pr-3 font-semibold text-right hidden sm:table-cell">Avg cost</th>
                <th className="py-1.5 pr-3 font-semibold text-right">Cost basis</th>
                <th className="py-1.5 font-semibold text-right hidden sm:table-cell">Since</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((h) => (
                <tr key={`${h.account ?? ''}${h.symbol}${h.side}`} style={{ borderTop: '1px solid var(--color-border)' }}>
                  <td className="py-2 pr-3"><span className="font-bold" style={{ color: 'var(--color-text-primary)' }}>{h.symbol}</span>{h.side === 'short' && <span className="ml-1.5 text-fine font-semibold" style={{ color: 'var(--color-rose)' }}>short</span>}{h.name && <span className="block text-fine truncate max-w-[220px]" style={{ color: 'var(--color-text-muted)' }}>{h.name}</span>}</td>
                  {withAccount && <td className="py-2 pr-3">{h.account}</td>}
                  <td className="py-2 pr-3 text-right tabular-nums">{Math.abs(h.quantity).toLocaleString('en-US', { maximumFractionDigits: 4 })}</td>
                  <td className="py-2 pr-3 text-right tabular-nums hidden sm:table-cell">{money(h.avgCost)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold" style={{ color: 'var(--color-text-primary)' }}>{money(h.costBasis)}</td>
                  <td className="py-2 text-right tabular-nums hidden sm:table-cell">{longDate(h.since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-fine mt-2" style={{ color: 'var(--color-text-muted)' }}>Current prices are not synced yet, so holdings show what you paid; the account value above comes from the bank balance.</p>
        </div>
      )}
    </div>
  );
}
