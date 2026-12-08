import { describe, expect, it } from 'vitest';
import { mapHoldings } from './holdings.mapper';

/* A trimmed /investments/holdings/get answer: two positions, a money-market sweep
   and a holding on an account we do not track. */
const response = {
  holdings: [
    { account_id: 'acc_schwab', security_id: 'sec_soxl', institution_price: 28.4, institution_price_as_of: '2026-12-08', institution_value: 2840, cost_basis: 3100, quantity: 100, iso_currency_code: 'USD' },
    { account_id: 'acc_schwab', security_id: 'sec_vti', institution_price: 310.25, institution_price_as_of: '2026-12-08', institution_value: 3102.5, cost_basis: null, quantity: 10, iso_currency_code: 'USD' },
    { account_id: 'acc_schwab', security_id: 'sec_cash', institution_price: 1, institution_price_as_of: null, institution_value: 1240.11, cost_basis: 1240.11, quantity: 1240.11, iso_currency_code: 'USD' },
    { account_id: 'acc_other', security_id: 'sec_vti', institution_price: 310.25, institution_price_as_of: '2026-12-08', institution_value: 620.5, cost_basis: 500, quantity: 2, iso_currency_code: 'USD' },
  ],
  securities: [
    { security_id: 'sec_soxl', name: 'Direxion Daily Semiconductor Bull 3X', ticker_symbol: 'SOXL', type: 'etf', is_cash_equivalent: false },
    { security_id: 'sec_vti', name: 'Vanguard Total Stock Market ETF', ticker_symbol: 'VTI', type: 'etf', is_cash_equivalent: false },
    { security_id: 'sec_cash', name: 'Schwab Bank Sweep', ticker_symbol: null, type: 'cash', is_cash_equivalent: true },
  ],
};

describe('mapHoldings', () => {
  it('groups positions by Plaid account, keeps only the accounts asked for and folds cash equivalents into cash', () => {
    const out = mapHoldings(response, ['acc_schwab']);
    expect([...out.keys()]).toEqual(['acc_schwab']);
    const schwab = out.get('acc_schwab')!;
    expect(schwab.cash).toBe(1240.11);
    expect(schwab.positions).toEqual([
      { symbol: 'SOXL', name: 'Direxion Daily Semiconductor Bull 3X', type: 'etf', quantity: 100, price: 28.4, priceAsOf: '2026-12-08', value: 2840, costBasis: 3100 },
      { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF', type: 'etf', quantity: 10, price: 310.25, priceAsOf: '2026-12-08', value: 3102.5, costBasis: null },
    ]);
  });

  it('gives an asked-for account with nothing held an empty entry', () => {
    const out = mapHoldings(response, ['acc_schwab', 'acc_empty']);
    expect(out.get('acc_empty')).toEqual({ cash: 0, positions: [] });
  });

  it('falls back to the security id as the symbol when the broker has no ticker', () => {
    const out = mapHoldings({
      holdings: [{ account_id: 'a', security_id: 'sec_x', institution_price: 2, institution_price_as_of: null, institution_value: 20, cost_basis: 18, quantity: 10, iso_currency_code: 'USD' }],
      securities: [{ security_id: 'sec_x', name: 'Private fund', ticker_symbol: null, type: 'mutual fund', is_cash_equivalent: false }],
    }, ['a']);
    expect(out.get('a')!.positions[0]).toMatchObject({ symbol: 'Private fund', name: 'Private fund', value: 20 });
  });
});
