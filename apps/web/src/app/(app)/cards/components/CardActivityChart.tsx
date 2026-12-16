'use client';

/* Twelve months of the selected card: spending bars (and payments when asked) with the
   balance line over them, from GET /cards/:id/activity. Cached per card by the client
   cache, so flipping between cards never refetches inside the dedupe window. Never fakes
   a value: a month with no snapshot has a bar and no point on the line. */

import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi } from '@/hooks/useApi';
import { useThemeColors } from '@/components/ThemeProvider';
import { makeChartTheme } from '@/components/dashboard/chartTheme';
import PanelSkeleton from '@/components/dashboard/PanelSkeleton';
import { StretchTabs } from '@/components/ui/StretchTabs';
import { useNarrowScreen } from '@/hooks/useNarrowScreen';
import type { CardActivity } from '@/lib/cards/types';
import { activityCaption, activityTotals, chartRows, utilizationMark } from '@/lib/cards/activity';
import { MUTED } from './panel';

const MONTHS = 12;
const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
/* Axis money with one decimal in the thousands ($1.1k) so two ticks never read the same. */
const axisMoney = (v: number) => { const a = Math.abs(v); return `${v < 0 ? '-' : ''}$${a >= 1000 ? `${(a / 1000).toFixed(a % 1000 ? 1 : 0)}k` : a}`; };
const SERIES = [{ id: 'spend', label: 'Spending' }, { id: 'both', label: 'Spending + payments' }] as const;
type Series = (typeof SERIES)[number]['id'];
const NAMES: Record<string, string> = { spent: 'Spent', paid: 'Paid', balance: 'Balance' };

interface Props { accountId: string; kind: 'credit' | 'debit'; creditLimit: number | null; today: string }

export default function CardActivityChart({ accountId, kind, creditLimit, today }: Props) {
  const { data, loading, error } = useApi<CardActivity | null>(`/cards/${accountId}/activity?months=${MONTHS}`, null);
  const c = useThemeColors();
  const theme = useMemo(() => makeChartTheme(c), [c]);
  const narrow = useNarrowScreen();
  const [series, setSeries] = useState<Series>('spend');
  const rows = useMemo(() => (data ? chartRows(data, today) : []), [data, today]);
  const totals = data ? activityTotals(data.months) : null;
  const caption = data ? activityCaption(data, today) : null;
  const mark = kind === 'credit' ? utilizationMark(creditLimit) : null;
  const empty = totals !== null && totals.count === 0;

  return (
    <section data-testid="card-activity" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="text-xs font-semibold" style={MUTED}>Last {MONTHS} months</p>
        {totals && !empty && (
          <p className="text-fine tabular-nums" style={MUTED}>Spent <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{money(totals.spent)}</span> · Paid <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{money(totals.paid)}</span></p>
        )}
      </div>
      {loading || (!data && !error) ? (
        <div className="flex" style={{ height: narrow ? 160 : 200 }}><PanelSkeleton kind="chart" /></div>
      ) : error || !data ? (
        <p className="text-xs py-6 text-center" style={MUTED}>Could not load this card’s activity.</p>
      ) : empty ? (
        <p className="text-xs py-6 text-center" style={MUTED}>{caption}</p>
      ) : (
        <>
          <div style={{ height: narrow ? 160 : 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 8, right: narrow ? 4 : 8, left: 0, bottom: 0 }}>
                <CartesianGrid {...theme.grid} />
                <XAxis dataKey="label" {...theme.xAxis} interval={narrow ? 1 : 0} />
                <YAxis yAxisId="left" {...theme.yAxis} tickFormatter={axisMoney} allowDecimals={false} />
                <YAxis yAxisId="right" orientation="right" {...theme.yAxis} tickFormatter={axisMoney} allowDecimals={false} hide={narrow} />
                <Tooltip {...theme.tooltip} formatter={(v, name) => [`$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, NAMES[String(name)] ?? String(name)]} />
                {mark !== null && (
                  <ReferenceLine yAxisId="right" y={mark} stroke={c.textMuted} strokeDasharray="4 4" ifOverflow="extendDomain"
                    label={narrow ? undefined : { value: '30%', position: 'insideTopRight', fill: c.textMuted, className: 'text-fine' }} />
                )}
                <Bar yAxisId="left" dataKey="spent" name="spent" fill={c.orange} fillOpacity={0.85} maxBarSize={22} radius={[3, 3, 0, 0]} />
                {series === 'both' && <Bar yAxisId="left" dataKey="paid" name="paid" fill={c.green} fillOpacity={0.7} maxBarSize={22} radius={[3, 3, 0, 0]} />}
                <Line yAxisId="right" type="monotone" dataKey="balance" name="balance" stroke={c.sky} strokeWidth={2} connectNulls={false} dot={{ r: 2.5 }} activeDot={{ r: 4 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <StretchTabs items={SERIES} value={series} onChange={setSeries} role="radiogroup" ariaLabel="Chart series" size="xs" />
            <p className="text-fine flex items-center gap-3" style={MUTED}>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: c.sky }} />Balance</span>
              {caption && <span>{caption}</span>}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
