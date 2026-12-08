/* What an account holds today and what each position is worth against what was
   paid. Pure. The live side comes from Plaid Holdings (plaid/holdings.mapper.ts);
   when the broker reports no cost basis for a position, the engine's FIFO lots
   for the same symbol stand in (costSource 'cofre'). An account with no live
   feed (manual, not consented, Plaid error) is shown at cost from the engine
   lots alone. Weights are shares of the total value, cash included; at cost
   they are shares of the cost basis. */

import type { OpenPosition } from './performance';
import type { AccountLiveHoldings, LivePosition } from '../plaid/holdings.mapper';
export type { LivePosition } from '../plaid/holdings.mapper';

export type HoldingsStatus = 'live' | 'at_cost';
/** Why an account is at cost rather than live. */
export type HoldingsReason = 'manual' | 'disabled' | 'not_consented' | 'pending' | 'unsupported' | 'error';

export interface HoldingRow {
  symbol: string;
  name: string | null;
  type: string | null;
  /** Set on combined (multi-account) rows. */
  account?: string;
  /** Negative for a short position. */
  quantity: number;
  price: number | null;
  priceAsOf: string | null;
  value: number | null;
  costBasis: number | null;
  costSource: 'broker' | 'cofre' | null;
  unrealized: number | null;
  unrealizedPct: number | null;
  /** Share of the account's (or portfolio's) value in percent. */
  weight: number;
}

export interface HoldingsTotals {
  /** Positions + cash; null at cost. */
  value: number | null;
  /** Positions only; null at cost. */
  invested: number | null;
  /** Sum of the known cost bases. */
  costBasis: number;
  /** Sum over positions with a known cost; null when none has one. */
  unrealized: number | null;
  unrealizedPct: number | null;
  cash: number | null;
  positions: number;
  /** Positions with a live price. */
  priced: number;
  /** Positions whose cost nobody knows. */
  unknownCost: number;
}

export interface AccountHoldingsResult {
  status: HoldingsStatus;
  reason?: HoldingsReason;
  cash: number | null;
  positions: HoldingRow[];
  totals: HoldingsTotals;
}

const cents = (n: number) => Math.round(n * 100) / 100 + 0;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);

function row(symbol: string, name: string | null, type: string | null, quantity: number, live: LivePosition | null, costBasis: number | null, costSource: HoldingRow['costSource']): HoldingRow {
  const value = live ? live.value : null;
  const unrealized = value != null && costBasis != null ? cents(value - costBasis) : null;
  return {
    symbol, name, type, quantity,
    price: live ? live.price : null, priceAsOf: live ? live.priceAsOf : null, value,
    costBasis, costSource, unrealized,
    unrealizedPct: unrealized != null && costBasis != null && costBasis > 0 ? pct(unrealized, costBasis) : null,
    weight: 0,
  };
}

function totalsOf(positions: HoldingRow[], cash: number | null, live: boolean): HoldingsTotals {
  const invested = live ? cents(positions.reduce((s, p) => s + (p.value ?? 0), 0)) : null;
  const costBasis = cents(positions.reduce((s, p) => s + (p.costBasis ?? 0), 0));
  /* A total P&L needs every position priced: an at-cost view keeps the rows' own figures but no sum. */
  const known = live ? positions.filter((p) => p.unrealized != null) : [];
  const unrealized = known.length ? cents(known.reduce((s, p) => s + (p.unrealized ?? 0), 0)) : null;
  const knownCost = cents(known.reduce((s, p) => s + (p.costBasis ?? 0), 0));
  return {
    value: invested == null ? null : cents(invested + (cash ?? 0)),
    invested, costBasis, unrealized,
    unrealizedPct: unrealized != null && knownCost > 0 ? pct(unrealized, knownCost) : null,
    cash, positions: positions.length,
    priced: positions.filter((p) => p.price != null).length,
    unknownCost: positions.filter((p) => p.costBasis == null).length,
  };
}

function weigh(positions: HoldingRow[], totals: HoldingsTotals): HoldingRow[] {
  const whole = totals.value != null ? totals.value : totals.costBasis;
  return positions.map((p) => ({ ...p, weight: pct(totals.value != null ? (p.value ?? 0) : (p.costBasis ?? 0), whole) }));
}

/** One account: the broker's live positions with cost filled in from the engine lots, or the lots at cost. */
export function composeAccountHoldings(input: { live: AccountLiveHoldings | null; reason?: HoldingsReason; engine: OpenPosition[] }): AccountHoldingsResult {
  if (input.live) {
    const lots = new Map<string, OpenPosition>();
    for (const l of input.engine) if (!lots.has(l.symbol)) lots.set(l.symbol, l);
    const positions = input.live.positions.map((p) => {
      const lot = p.costBasis == null ? lots.get(p.symbol) : undefined;
      const costBasis = p.costBasis ?? lot?.costBasis ?? null;
      return row(p.symbol, p.name, p.type, p.quantity, p, costBasis, p.costBasis != null ? 'broker' : lot ? 'cofre' : null);
    });
    const totals = totalsOf(positions, input.live.cash, true);
    return { status: 'live', cash: input.live.cash, positions: weigh(positions, totals), totals };
  }
  const positions = input.engine.map((l) => row(l.symbol, l.name, null, l.quantity, null, l.costBasis, 'cofre'));
  const totals = totalsOf(positions, null, false);
  return { status: 'at_cost', reason: input.reason ?? 'manual', cash: null, positions: weigh(positions, totals), totals };
}

/** Every account added up; rows keep their account label. Live only when every account is live. */
export function combineHoldings(parts: { label: string; holdings: AccountHoldingsResult }[]): AccountHoldingsResult {
  const live = parts.length > 0 && parts.every((p) => p.holdings.status === 'live');
  const positions = parts
    .flatMap((p) => p.holdings.positions.map((h) => ({ ...h, account: p.label })))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || (b.costBasis ?? 0) - (a.costBasis ?? 0));
  const cashes = parts.map((p) => p.holdings.cash).filter((c): c is number => c != null);
  const cash = cashes.length ? cents(cashes.reduce((s, c) => s + c, 0)) : null;
  const totals = totalsOf(positions, cash, live);
  const reason = live ? undefined : parts.find((p) => p.holdings.status !== 'live')?.holdings.reason;
  return { status: live ? 'live' : 'at_cost', ...(reason ? { reason } : {}), cash, positions: weigh(positions, totals), totals };
}
