/* Pure helpers for the Investing dashboard's live side: what GET /investments/holdings
   returns (apps/api/src/investments/holdings.ts), the allocation slices, the status
   line under each account, which bank links a Refresh must sync, and the KPI tiles
   that merge the period figures with today's positions. */

import type { PeriodFigures } from './investing';

export type HoldingsStatus = 'live' | 'at_cost';
export type HoldingsReason = 'manual' | 'disabled' | 'not_consented' | 'pending' | 'unsupported' | 'error';

export interface HoldingRow {
  symbol: string;
  name: string | null;
  type: string | null;
  account?: string;
  quantity: number;
  price: number | null;
  priceAsOf: string | null;
  value: number | null;
  costBasis: number | null;
  costSource: 'broker' | 'cofre' | null;
  unrealized: number | null;
  unrealizedPct: number | null;
  weight: number;
}
export interface HoldingsTotals {
  value: number | null;
  invested: number | null;
  costBasis: number;
  unrealized: number | null;
  unrealizedPct: number | null;
  cash: number | null;
  positions: number;
  priced: number;
  unknownCost: number;
}
export interface HoldingsResult {
  status: HoldingsStatus;
  reason?: HoldingsReason;
  cash: number | null;
  positions: HoldingRow[];
  totals: HoldingsTotals;
}
export interface AccountHoldings extends HoldingsResult {
  account: { id: string; bankName: string; accountName: string; accountType: string; plaidItemId: string | null };
  meta: { kind: 'broker' | 'prop_firm'; status: string; provider: string };
  asOf: string | null;
  lastSync: string | null;
}
export interface ProjectHoldings {
  project: { id: string; name: string };
  asOf: string | null;
  accounts: AccountHoldings[];
  combined: HoldingsResult;
}

export const money = (n: number, signed = false): string => {
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!signed || n === 0) return `$${abs}`;
  return n < 0 ? `-$${abs}` : `+$${abs}`;
};
export const signedPct = (p: number): string => `${p >= 0 ? '+' : '-'}${Math.abs(p).toFixed(2)}%`;

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** "just now" / "45m ago" / "5h ago" / "3d ago" / a short date — lowercase so it reads mid-sentence. */
export function ago(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never';
  const diff = now.getTime() - new Date(iso).getTime();
  if (diff < MIN) return 'just now';
  if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export interface AllocationSlice { key: string; label: string; value: number; pct: number; count?: number }

/** The largest `max` positions by value (by cost when nothing is priced), the rest as Other, cash as its own slice. */
export function allocationSlices(rows: HoldingRow[], cash: number | null, max = 6): AllocationSlice[] {
  const live = rows.some((r) => r.value != null);
  const sized = rows
    .map((r) => ({ key: `${r.account ?? ''}${r.symbol}`, label: r.symbol, value: live ? (r.value ?? 0) : (r.costBasis ?? 0) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const cashValue = live && cash != null && cash > 0 ? cash : 0;
  const total = sized.reduce((s, r) => s + r.value, 0) + cashValue;
  if (total <= 0) return [];
  const pct = (v: number) => Math.round((v / total) * 10000) / 100;
  const head = sized.slice(0, max).map((r) => ({ ...r, pct: pct(r.value) }));
  const tail = sized.slice(max);
  const out: AllocationSlice[] = [...head];
  if (tail.length) {
    const value = tail.reduce((s, r) => s + r.value, 0);
    out.push({ key: 'other', label: 'Other', value, pct: pct(value), count: tail.length });
  }
  if (cashValue > 0) out.push({ key: 'cash', label: 'Cash', value: cashValue, pct: pct(cashValue) });
  return out;
}

const REASON_TEXT: Record<HoldingsReason, string> = {
  manual: 'positions at cost',
  disabled: 'live prices are not enabled',
  not_consented: 'enable investment activity in Settings for live prices',
  pending: 'the bank is still preparing investment data',
  unsupported: 'this bank does not share positions',
  error: 'live prices unavailable right now, positions at cost',
};

/** The one line under an account row: connection, last sync, price freshness or why it is at cost. */
export function accountStatusLine(a: AccountHoldings, now: Date = new Date()): { kind: 'live' | 'manual' | 'stale'; text: string } {
  if (a.meta.provider !== 'plaid') return { kind: 'manual', text: 'Manual · positions at cost · balance from Settings' };
  const synced = a.lastSync ? `synced ${ago(a.lastSync, now)}` : 'never synced';
  if (a.status === 'live') return { kind: 'live', text: `Connected · ${synced} · prices ${ago(a.asOf, now)}` };
  return { kind: 'stale', text: `Connected · ${synced} · ${REASON_TEXT[a.reason ?? 'error']}` };
}

/** Every bank link behind the accounts, once each, in account order — what Refresh syncs. */
export function refreshableItems(accounts: Pick<AccountHoldings, 'account'>[]): string[] {
  const out: string[] = [];
  for (const a of accounts) if (a.account.plaidItemId && !out.includes(a.account.plaidItemId)) out.push(a.account.plaidItemId);
  return out;
}

export interface KpiTile { label: string; value: string; sub: string; tone: 'up' | 'down' | 'flat' | 'muted' | 'cost' }
const sign = (n: number): KpiTile['tone'] => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');

/** Six tiles: live unrealized P&L when the broker prices the positions, else the period's; then the period's realized, income, fees, deposits; then cash or invested. */
export function kpiTiles(f: PeriodFigures, t: HoldingsTotals, status: HoldingsStatus): KpiTile[] {
  const live = status === 'live';
  const unrealized: KpiTile = live && t.unrealized != null
    ? { label: 'Unrealized P&L · today', value: money(t.unrealized, true), sub: `${t.unrealizedPct == null ? '' : `${signedPct(t.unrealizedPct)} on `}${money(t.costBasis)} invested${t.unknownCost ? ` · ${t.unknownCost} position${t.unknownCost === 1 ? '' : 's'} with unknown cost left out` : ''}`, tone: sign(t.unrealized) }
    : f.unrealized != null
    ? { label: 'Unrealized', value: money(f.unrealized, true), sub: 'Still held · this period', tone: sign(f.unrealized) }
    : { label: 'Unrealized', value: '—', sub: 'Needs prices or history', tone: 'muted' };
  const last: KpiTile = live && t.cash != null
    ? { label: 'Cash', value: money(t.cash), sub: 'Uninvested, in the account', tone: 'flat' }
    : { label: 'Invested', value: money(t.costBasis), sub: 'Cost of the positions held', tone: 'flat' };
  return [
    unrealized,
    { label: 'Realized', value: money(f.realized, true), sub: 'Closed trades, this period', tone: sign(f.realized) },
    { label: 'Dividends & interest', value: money(f.income, true), sub: 'Received as cash', tone: f.income > 0 ? 'up' : 'flat' },
    { label: 'Fees', value: f.fees ? `-${money(f.fees)}` : money(0), sub: 'Account & margin fees', tone: f.fees ? 'cost' : 'flat' },
    { label: f.netDeposits < 0 ? 'You took out' : 'You added', value: money(f.netDeposits, true), sub: `${money(f.contributions)} in · ${money(f.withdrawals)} out`, tone: 'flat' },
    last,
  ];
}
