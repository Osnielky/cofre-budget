'use client';

import { useEffect, useId, useState } from 'react';
import { isClosed } from '@/lib/projects/closure';
import { headlineFigures, money, portfolioTotals, relativeDay, sparklinePoints, type InvestingHeadline, type OverviewProject, type TradingHeadline } from '@/lib/projects/overview';
import { investingHeadline } from '@/lib/projects/investing';
import { Stagger, StaggerItem } from '@/components/motion/stagger';
import StatTile from '@/components/StatTile';

/* The Projects landing: a strip of totals across every project and one card per
   project with the three figures its type cares about, a six-month sparkline and
   when it last moved. Clicking a card opens the full-width detail (page.tsx).
   Trading cards ask /investments/performance once per project for realized
   figures; the engine lives on the API. Spec: docs/superpowers/specs/2026-10-29-projects-overview-design.md */

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

export interface OverviewCardProject extends OverviewProject {
  name: string;
  icon: string;
  color: string | null;
  imageUrl?: string | null;
  description?: string | null;
}

interface Props {
  projects: OverviewCardProject[];
  loading: boolean;
  showClosed: boolean;
  onToggleClosed: () => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
  typeLabel: (type: string) => string;
}

const TONE: Record<'up' | 'down' | 'flat', string> = { up: 'var(--color-green)', down: 'var(--color-rose)', flat: 'var(--color-text-primary)' };

/* Strip icons (stroke paths, 24×24), the same style as the dashboard tiles. */
function StatIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_LAYERS  = 'M12 3 2 8l10 5 10-5-10-5Z M2 13l10 5 10-5 M2 18l10 5 10-5';
const ICON_WALLET  = 'M21 12V7H5a2 2 0 0 1 0-4h14v4 M3 5v14a2 2 0 0 0 2 2h16v-5 M18 12a2 2 0 0 0 0 4h4v-4Z';
const ICON_TRENDUP = 'M22 7l-8.5 8.5-5-5L2 17 M16 7h6v6';
const ICON_TRENDDN = 'M22 17l-8.5-8.5-5 5L2 7 M16 17h6v-6';
const ICON_SCALE   = 'M12 3v18 M5 21h14 M3 8l4 8h-8l4-8Z M17 8l4 8h-8l4-8Z M5 8h14';
const ICON_CLOCK   = 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 7v5l3 2';

const glass: React.CSSProperties = {
  background: 'var(--color-surface)',
  backdropFilter: 'var(--glass-blur)',
  WebkitBackdropFilter: 'var(--glass-blur)',
  border: 'var(--glass-border)',
  boxShadow: 'var(--glass-shadow)',
};

/* One performance request per trading project, shared across re-renders. */
const tradingCache = new Map<string, Promise<TradingHeadline | null>>();
function useTradingHeadline(p: OverviewCardProject): TradingHeadline | null {
  const [value, setValue] = useState<TradingHeadline | null>(null);
  const wanted = p.type === 'trading' && (p.accounts?.length ?? 0) > 0;
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    let req = tradingCache.get(p.id);
    if (!req) {
      req = fetch(`${API}/investments/performance?projectId=${encodeURIComponent(p.id)}`, { credentials: 'include' })
        .then(async (r) => {
          if (!r.ok) return null;
          const d = await r.json();
          return { realizedPnl: d.combined.realizedPnl, winRate: d.combined.trades.winRate, closed: d.combined.trades.closed } as TradingHeadline;
        })
        .catch(() => null);
      tradingCache.set(p.id, req);
    }
    req.then((v) => { if (!cancelled) setValue(v); });
    return () => { cancelled = true; };
  }, [p.id, wanted]);
  return wanted ? value : null;
}
/* One portfolio request (YTD) per investing project, shared across re-renders. */
const investingCache = new Map<string, Promise<InvestingHeadline | null>>();
function useInvestingHeadline(p: OverviewCardProject): InvestingHeadline | null {
  const [value, setValue] = useState<InvestingHeadline | null>(null);
  const wanted = p.type === 'investing' && (p.accounts?.length ?? 0) > 0;
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    let req = investingCache.get(p.id);
    if (!req) {
      req = fetch(`${API}/investments/portfolio?projectId=${encodeURIComponent(p.id)}&period=ytd`, { credentials: 'include' })
        .then(async (r) => (r.ok ? investingHeadline(await r.json()) : null))
        .catch(() => null);
      investingCache.set(p.id, req);
    }
    req.then((v) => { if (!cancelled) setValue(v); });
    return () => { cancelled = true; };
  }, [p.id, wanted]);
  return wanted ? value : null;
}
/** Call after a project changes so its card re-fetches. */
export function invalidateTradingHeadline(projectId: string) { tradingCache.delete(projectId); investingCache.delete(projectId); }

export default function ProjectsOverview({ projects, loading, showClosed, onToggleClosed, onOpen, onCreate, typeLabel }: Props) {
  const totals = portfolioTotals(projects);
  const visible = [...projects]
    .filter((p) => showClosed || !isClosed(p.status))
    .sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)) || (b.lastActivity ?? '').localeCompare(a.lastActivity ?? ''));

  return (
    <Stagger className="px-3 sm:px-6 py-4 sm:py-5 flex flex-col gap-4 sm:gap-5" data-testid="projects-overview">
      {/* Portfolio strip: two-up on phones, four-up from sm. */}
      <StaggerItem className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
        <StatTile lift label="Projects" value={`${totals.active} active`} sub={totals.closed ? `${totals.closed} sold or closed` : 'none closed'}
          accent="var(--color-card-sky)" icon={<StatIcon d={ICON_LAYERS} />} loading={loading} />
        <StatTile lift label="Cost basis" value={money(totals.costBasis)} sub="across every project"
          accent="var(--color-card-violet)" icon={<StatIcon d={ICON_WALLET} />} loading={loading} />
        <StatTile lift label="Income" value={money(totals.income)} sub="sales, payouts, revenue"
          accent="var(--color-green)" valueTone="var(--color-green)" icon={<StatIcon d={ICON_TRENDUP} />} loading={loading} />
        <StatTile lift label="Net" value={money(totals.net, true)} sub="income minus every cost"
          accent={totals.net < 0 ? 'var(--color-rose)' : 'var(--color-green)'}
          valueTone={totals.net > 0 ? 'var(--color-green)' : totals.net < 0 ? 'var(--color-rose)' : undefined}
          icon={<StatIcon d={totals.net < 0 ? ICON_TRENDDN : ICON_SCALE} />} loading={loading} />
      </StaggerItem>

      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-4 flex flex-col gap-4" style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
              <div className="flex items-center gap-3"><div className="skel w-12 h-12 rounded-2xl" /><div className="flex-1 flex flex-col gap-2"><div className="skel h-3.5 w-2/5" /><div className="skel h-3 w-1/4" /></div></div>
              <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((j) => <div key={j} className="flex flex-col gap-2"><div className="skel h-2.5 w-3/5" /><div className="skel h-5 w-4/5" /></div>)}</div>
              <div className="skel h-9 w-full" />
            </div>
          ))}
        </div>
      )}

      {!loading && projects.length === 0 && (
        <StaggerItem className="flex flex-col items-center gap-3 text-center py-16 px-4" style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
          <span className="text-5xl opacity-25">📦</span>
          <p className="font-semibold text-sm">No projects yet</p>
          <p className="text-xs max-w-xs" style={{ color: 'var(--color-text-muted)' }}>Track a car flip, a rental, a side business or a trading account — cost basis, income and the result.</p>
          <button onClick={onCreate} className="btn-gold mt-1 px-4 py-2 text-xs font-semibold text-white rounded-xl">
            Create first project
          </button>
        </StaggerItem>
      )}

      {/* Cards, each rising in its turn. The wrapper takes the motion so the card keeps its hover lift. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4">
        {visible.map((p) => (
          <StaggerItem key={p.id} className="min-w-0 flex flex-col [&>*]:flex-1">
            <ProjectCard p={p} onOpen={onOpen} typeLabel={typeLabel} />
          </StaggerItem>
        ))}
      </div>

      {projects.some((p) => isClosed(p.status)) && (
        <button type="button" onClick={onToggleClosed} aria-pressed={showClosed}
          className="self-start flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors hover:bg-[color-mix(in_srgb,currentColor_6%,transparent)]"
          style={{ border: '1px dashed var(--color-border)', color: 'var(--color-text-secondary)' }}>
          {showClosed ? 'Hide sold & terminated' : `Show sold & terminated (${projects.filter((p) => isClosed(p.status)).length})`}
        </button>
      )}
    </Stagger>
  );
}

function ProjectCard({ p, onOpen, typeLabel }: { p: OverviewCardProject; onOpen: (id: string) => void; typeLabel: (t: string) => string }) {
  const color = p.color || '#9B6DFF';
  const sold = p.status === 'sold';
  const closed = isClosed(p.status);
  const trading = useTradingHeadline(p);
  const investing = useInvestingHeadline(p);
  const figures = headlineFigures(p, trading, investing);
  const points = sparklinePoints(p.monthly);
  const accounts = p.accounts?.length ?? 0;
  const status = sold
    ? { label: 'Sold', color: 'var(--color-card-sky)' }
    : closed ? { label: 'Terminated', color: 'var(--color-text-muted)' } : { label: 'Active', color: 'var(--color-green)' };
  const meta = p.type === 'investing'
    ? accountsLabel(accounts)
    : `${p.txCount} transaction${p.txCount === 1 ? '' : 's'}${p.type === 'trading' && accounts > 0 ? ` · ${accounts} account${accounts === 1 ? '' : 's'}` : ''}`;

  return (
    <button type="button" onClick={() => onOpen(p.id)} data-testid="project-card"
      className="group text-left flex flex-col overflow-hidden transition-all duration-150 card-lift"
      style={{
        ...glass, borderRadius: 'var(--radius-card)', cursor: 'pointer',
        background: `linear-gradient(160deg, ${color}1a 0%, var(--color-surface) 45%)`,
        opacity: closed ? 0.7 : 1,
      }}>
      {/* The project's colour as a thin band across the top, the way an account row carries its accent. */}
      <div className="h-[3px] w-full shrink-0" style={{ background: `linear-gradient(90deg, ${color} 0%, ${color}66 60%, transparent 100%)` }} aria-hidden="true" />

      <div className="p-4 flex flex-col gap-4 flex-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-[22px] shrink-0 overflow-hidden"
            style={{ background: `${color}22`, border: `1px solid ${color}55`, boxShadow: `0 6px 18px ${color}33` }}>
            {p.imageUrl ? <img src={p.imageUrl} alt="" className="w-full h-full object-cover" /> : p.icon}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[15px] leading-5 truncate" style={{ color: 'var(--color-text-primary)' }}>{p.name}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-fine font-bold px-1.5 py-0.5 rounded-md" style={{ background: `${color}20`, color, border: `1px solid ${color}35` }}>{typeLabel(p.type)}</span>
              <span className="inline-flex items-center gap-1.5 text-fine font-semibold" style={{ color: status.color }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: status.color, boxShadow: closed ? 'none' : `0 0 0 3px color-mix(in srgb, ${status.color} 22%, transparent)` }} aria-hidden="true" />
                {status.label}
              </span>
            </div>
          </div>
          <span className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--color-text-muted)' }} aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {figures.map((f, i) => (
            <div key={f.label} className="min-w-0" style={i ? { borderLeft: '1px solid color-mix(in srgb, var(--color-text-primary) 8%, transparent)', paddingLeft: 10 } : undefined}>
              <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>{f.label}</p>
              <p className="text-[15px] leading-6 font-bold truncate tabular-nums mt-0.5" style={{ color: TONE[f.tone] }}>{f.value}</p>
            </div>
          ))}
        </div>

        <Sparkline points={points} color={color} />

        <div className="flex items-center justify-between gap-2 text-fine pt-3 mt-auto" style={{ color: 'var(--color-text-muted)', borderTop: '1px solid color-mix(in srgb, var(--color-text-primary) 8%, transparent)' }}>
          <span className="truncate">{meta}{p.description ? ` · ${p.description}` : ''}</span>
          <span className="shrink-0 inline-flex items-center gap-1"><StatIcon d={ICON_CLOCK} />{relativeDay(p.lastActivity)}</span>
        </div>
      </div>
    </button>
  );
}

/** An investing card follows accounts rather than filing transactions. */
const accountsLabel = (n: number) => (n === 0 ? 'No account followed' : `${n} account${n === 1 ? '' : 's'} followed`);

/* Six-month cumulative net across the card's width: a line over a soft fill, green
   when it ends above where it started, rose below; a flat hairline when nothing moved. */
function Sparkline({ points, color }: { points: number[]; color: string }) {
  const gid = useId();
  const w = 100, h = 36, pad = 3;
  if (points.length < 2) {
    return (
      <div className="h-9 flex items-center" aria-hidden="true">
        <div className="w-full border-t border-dashed" style={{ borderColor: 'color-mix(in srgb, var(--color-text-primary) 12%, transparent)' }} />
      </div>
    );
  }
  const lo = Math.min(0, ...points), hi = Math.max(0, ...points);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (i / (points.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - lo) / span) * (h - pad * 2);
  const line = points.map((v, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L ${x(points.length - 1).toFixed(1)} ${y(0).toFixed(1)} L ${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`;
  const end = points[points.length - 1];
  const stroke = end > 0 ? 'var(--color-green)' : end < 0 ? 'var(--color-rose)' : color;
  return (
    <svg className="w-full h-9 block" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={end < 0 ? 0.04 : 0.28} />
          <stop offset="100%" stopColor={stroke} stopOpacity={end < 0 ? 0.28 : 0.02} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <line x1={pad} x2={w - pad} y1={y(0)} y2={y(0)} stroke="var(--color-border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
