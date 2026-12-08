/* Pure mapping of Plaid's /investments/holdings/get answer into per-account
   positions and cash. The broker's own price, value and (when it reports one)
   cost basis are kept as they come; investments/holdings.ts turns them into
   P&L. Cash and cash equivalents (sweep funds, money markets) are summed into
   `cash` rather than listed as positions. */

export interface PlaidHoldingLite {
  account_id: string;
  security_id: string;
  institution_price: number;
  institution_price_as_of?: string | null;
  institution_value: number;
  cost_basis: number | null;
  quantity: number;
  iso_currency_code?: string | null;
}
export interface PlaidHoldingSecurityLite {
  security_id: string;
  name: string | null;
  ticker_symbol: string | null;
  type?: string | null;
  is_cash_equivalent?: boolean | null;
}

/** One holding as the broker prices it today. */
export interface LivePosition {
  symbol: string;
  name: string | null;
  type: string | null;
  quantity: number;
  price: number;
  priceAsOf: string | null;
  value: number;
  /** What the broker says was paid; null when it does not report one. */
  costBasis: number | null;
}
export interface AccountLiveHoldings { cash: number; positions: LivePosition[] }

const cents = (n: number) => Math.round(n * 100) / 100 + 0;

export function mapHoldings(res: { holdings: PlaidHoldingLite[]; securities: PlaidHoldingSecurityLite[] }, plaidAccountIds: string[]): Map<string, AccountLiveHoldings> {
  const securities = new Map(res.securities.map((s) => [s.security_id, s]));
  const out = new Map<string, AccountLiveHoldings>(plaidAccountIds.map((id) => [id, { cash: 0, positions: [] }]));
  for (const h of res.holdings) {
    const entry = out.get(h.account_id);
    if (!entry) continue;
    const sec = securities.get(h.security_id);
    const isCash = sec?.is_cash_equivalent === true || sec?.type === 'cash';
    if (isCash) { entry.cash = cents(entry.cash + (h.institution_value ?? 0)); continue; }
    entry.positions.push({
      symbol: sec?.ticker_symbol || sec?.name || h.security_id,
      name: sec?.name ?? null,
      type: sec?.type ?? null,
      quantity: h.quantity,
      price: h.institution_price,
      priceAsOf: h.institution_price_as_of ?? null,
      value: cents(h.institution_value),
      costBasis: h.cost_basis == null ? null : cents(h.cost_basis),
    });
  }
  return out;
}
