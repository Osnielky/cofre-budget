import { describe, it, expect } from 'vitest';
import { applyTermsToDetails, earliestIntroEnd, mergeTerms, scoreBand } from './terms-merge';
import type { CardTermsInput, CardTermsView, RateTerm } from './document-types';

const rate = (over: Partial<RateTerm>): RateTerm => ({ kind: 'purchase', apr: 24.74, variable: true, label: null, intro: null, ...over });
const intro = (endsOn: string | null, apr = 0) => ({ apr, endsOn, endsText: null, offerId: null, postingBy: null });

const empty: CardTermsInput = {
  productName: null, network: null, creditLine: null, cashCreditLine: null,
  rates: [], fees: [], rewards: null, benefits: [], gracePeriodDays: null, termsAsOf: null,
};

const confirmed: CardTermsView = {
  ...empty,
  productName: 'Customized Cash Rewards', network: 'visa', creditLine: 6000,
  rates: [rate({ intro: intro('2028-03-31') })],
  fees: [{ kind: 'foreign_transaction', pct: 3, min: null, max: null, flat: null, introPct: null, introUntil: null, note: null }],
  gracePeriodDays: 25, termsAsOf: '2026-11-26',
  choiceCategory: null, sourceDocumentIds: ['d1'], manualFields: [], updatedAt: '2026-11-26T00:00:00.000Z',
};

describe('mergeTerms', () => {
  it('a second document with nulls keeps the confirmed rates', () => {
    const incoming: CardTermsInput = { ...empty, creditLine: 7500, termsAsOf: '2027-01-10' };
    const { next, manualFields } = mergeTerms(confirmed, incoming, []);
    expect(next.rates).toEqual(confirmed.rates);
    expect(next.fees).toEqual(confirmed.fees);
    expect(next.productName).toBe('Customized Cash Rewards');
    expect(next.creditLine).toBe(7500);
    expect(next.termsAsOf).toBe('2027-01-10');
    expect(manualFields).toEqual([]);
  });

  it('an edited field becomes manual and a later extraction cannot replace it', () => {
    const edited = mergeTerms(confirmed, { ...empty, gracePeriodDays: 21 }, ['gracePeriodDays']);
    expect(edited.next.gracePeriodDays).toBe(21);
    expect(edited.manualFields).toEqual(['gracePeriodDays']);
    const later = mergeTerms({ ...confirmed, ...edited.next, manualFields: edited.manualFields }, { ...empty, gracePeriodDays: 25, creditLine: 9000 }, []);
    expect(later.next.gracePeriodDays).toBe(21);
    expect(later.next.creditLine).toBe(9000);
    expect(later.manualFields).toEqual(['gracePeriodDays']);
  });

  it('starts from nothing when the card has no terms yet', () => {
    const { next, manualFields } = mergeTerms(null, { ...empty, productName: 'Gold' }, ['productName']);
    expect(next.productName).toBe('Gold');
    expect(next.rates).toEqual([]);
    expect(manualFields).toEqual(['productName']);
  });
});

describe('earliestIntroEnd', () => {
  it('picks the soonest future intro end and ignores past ones', () => {
    const rates = [
      rate({ intro: intro('2026-01-31') }),
      rate({ kind: 'balance_transfer', intro: intro('2028-03-31') }),
      rate({ kind: 'cash_advance', intro: intro('2027-06-30') }),
      rate({ kind: 'penalty', intro: intro(null) }),
    ];
    expect(earliestIntroEnd(rates, '2026-12-15')).toBe('2027-06-30');
    expect(earliestIntroEnd([rate({})], '2026-12-15')).toBeNull();
  });
});

describe('applyTermsToDetails', () => {
  it('writes no APRs on a card whose Liabilities sync is still pending — the bank\'s live rate must not be locked out', () => {
    const { patch } = applyTermsToDetails({ liabilitiesStatus: 'pending', manualFields: [] }, terms, '2026-12-15');
    expect(patch.aprs).toBeUndefined();
    expect(patch.creditLimit).toBe(6000);
  });
  const terms: CardTermsInput = {
    ...empty, creditLine: 6000,
    rates: [
      rate({ intro: intro('2028-03-31') }),
      rate({ kind: 'balance_transfer', apr: 24.74, intro: intro('2028-03-31') }),
      rate({ kind: 'cash_advance', apr: 27.74, label: 'Direct deposit' }),
      rate({ kind: 'cash_advance', apr: 29.49, label: 'Bank' }),
      rate({ kind: 'penalty', apr: 29.99 }),
    ],
  };

  it('writes the limit and promo end but not aprs on a synced card', () => {
    const { patch, manualFields } = applyTermsToDetails({ liabilitiesStatus: 'synced', manualFields: ['rewardsBalance'] }, terms, '2026-12-15');
    expect(patch).toEqual({ creditLimit: 6000, promoAprEndsOn: '2028-03-31' });
    expect(manualFields.sort()).toEqual(['creditLimit', 'promoAprEndsOn', 'rewardsBalance']);
  });

  it('writes aprs with a special intro entry on a manual card', () => {
    const { patch, manualFields } = applyTermsToDetails({ liabilitiesStatus: 'manual', manualFields: [] }, terms, '2026-12-15');
    expect(patch.creditLimit).toBe(6000);
    expect(patch.promoAprEndsOn).toBe('2028-03-31');
    expect(patch.aprs).toEqual([
      { type: 'purchase', percentage: 24.74, balanceSubjectTo: null, interestCharged: null },
      { type: 'balance_transfer', percentage: 24.74, balanceSubjectTo: null, interestCharged: null },
      { type: 'cash_advance', percentage: 27.74, balanceSubjectTo: null, interestCharged: null },
      { type: 'special', percentage: 0, balanceSubjectTo: null, interestCharged: null },
    ]);
    expect(manualFields.sort()).toEqual(['aprs', 'creditLimit', 'promoAprEndsOn']);
  });

  it('writes nothing when the terms carry nothing for the details', () => {
    expect(applyTermsToDetails({ liabilitiesStatus: 'manual', manualFields: ['aprs'] }, empty, '2026-12-15')).toEqual({ patch: {}, manualFields: ['aprs'] });
  });
});

describe('scoreBand', () => {
  it('maps a score to the profile band', () => {
    expect(scoreBand(579)).toBe('<580');
    expect(scoreBand(580)).toBe('580-669');
    expect(scoreBand(712)).toBe('670-739');
    expect(scoreBand(740)).toBe('740-799');
    expect(scoreBand(800)).toBe('800+');
  });
});
