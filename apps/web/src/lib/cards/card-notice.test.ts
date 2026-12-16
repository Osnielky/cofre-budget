import { describe, it, expect } from 'vitest';
import { cardNotice } from './card-notice';
import type { CardView } from './types';
import { kitTerms } from './terms.fixture';

const base: CardView = {
  accountId: 'a', bankName: 'Chase', accountName: 'Freedom', last4: '1234', balance: 100,
  provider: 'plaid', plaidItemId: 'i', plaidItemStatus: 'active', creditLimit: 1000, officialName: null,
  aprs: [{ type: 'purchase', percentage: 20, balanceSubjectTo: null, interestCharged: null }],
  lastStatementBalance: null, lastStatementDate: null, minimumPayment: null, nextPaymentDueDate: null,
  lastPaymentAmount: null, lastPaymentDate: null, isOverdue: null, promoAprEndsOn: null, rewardsBalance: null,
  liabilitiesStatus: 'synced', manualFields: [], liabilitiesSyncedAt: null, hasBankData: true,
  terms: null, documents: { count: 0, latestKind: null, latestAt: null },
  closedOn: null, closedSource: null, missingFromBankSince: null,
};

describe('cardNotice', () => {
  it('nothing to say for a synced card', () => { expect(cardNotice(base)).toBeNull(); });
  it('a broken bank connection wins', () => {
    expect(cardNotice({ ...base, plaidItemStatus: 'error', liabilitiesStatus: 'not_consented' })?.kind).toBe('reconnect');
  });
  it('asks for consent on older links', () => {
    expect(cardNotice({ ...base, liabilitiesStatus: 'not_consented' })?.kind).toBe('enable');
  });
  it('says data is on the way', () => {
    expect(cardNotice({ ...base, liabilitiesStatus: 'pending' })?.kind).toBe('pending');
  });
  it('asks for details when the bank does not share them and none were typed', () => {
    expect(cardNotice({ ...base, liabilitiesStatus: 'unsupported', aprs: [] })?.kind).toBe('add_details');
    expect(cardNotice({ ...base, provider: 'manual', plaidItemId: null, plaidItemStatus: null, liabilitiesStatus: 'manual', creditLimit: null })?.kind).toBe('add_details');
  });
  it('asks for the APR or limit a synced card is missing', () => {
    expect(cardNotice({ ...base, aprs: [] })?.kind).toBe('add_details');
    expect(cardNotice({ ...base, creditLimit: null })?.message).toBe('Your bank didn’t send the APR or limit — add them yourself.');
  });
  it('keeps priority: a synced card with a broken bank still says reconnect', () => {
    expect(cardNotice({ ...base, aprs: [], plaidItemStatus: 'error' })?.kind).toBe('reconnect');
  });
  it('is quiet once a manual card has APR and limit', () => {
    expect(cardNotice({ ...base, provider: 'manual', plaidItemId: null, plaidItemStatus: null, liabilitiesStatus: 'manual' })).toBeNull();
  });

  it('promo_ending appears for an intro ending in 30 days and not for one in 90', () => {
    const soon = kitTerms();
    soon.rates[0].intro!.endsOn = '2027-01-14';
    const n = cardNotice({ ...base, terms: soon }, '2026-12-15');
    expect(n?.kind).toBe('promo_ending');
    expect(n?.message).toBe('0% on purchases ends Jan 14 — then 24.74% applies.');
    const later = kitTerms();
    later.rates[0].intro!.endsOn = '2027-03-15';
    expect(cardNotice({ ...base, terms: later }, '2026-12-15')).toBeNull();
  });
  it('no_terms is quieter than add_details', () => {
    expect(cardNotice({ ...base, aprs: [] }, '2026-12-15')?.kind).toBe('add_details');
    const n = cardNotice(base, '2026-12-15', { termsAvailable: true });
    expect(n?.kind).toBe('no_terms');
    expect(n?.message).toBe("Upload this card's welcome kit so Cofre knows its rewards and fees.");
    expect(cardNotice({ ...base, terms: kitTerms() }, '2026-12-15', { termsAvailable: true })).toBeNull();
  });

  it('maybe_closed wins over add_details after 7 missing days', () => {
    const n = cardNotice({ ...base, aprs: [], missingFromBankSince: '2026-12-02' }, '2026-12-09');
    expect(n?.kind).toBe('maybe_closed');
    expect(n?.message).toBe('Your bank stopped listing this card on Dec 2. Did you close it?');
    expect(cardNotice({ ...base, aprs: [], missingFromBankSince: '2026-12-02' }, '2026-12-05')?.kind).toBe('add_details');
  });
  it('a closed card reads its closed label and nothing else', () => {
    const n = cardNotice({ ...base, aprs: [], plaidItemStatus: 'error', closedOn: '2026-03-04', closedSource: 'bank' }, '2026-12-15');
    expect(n).toEqual({ kind: 'closed', message: 'Closed Mar 2026 · reported by your bank' });
  });
});
