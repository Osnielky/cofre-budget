import { describe, it, expect } from 'vitest';
import { keyFigures, knownFacts, missingSummary, termsOpenByDefault } from './panel';
import { buildDeck } from './deck';
import { kitTerms } from './terms.fixture';
import type { CardView, DebitView } from './types';

const credit = (over: Partial<CardView> = {}): CardView => ({
  accountId: 'c1', bankName: 'Some Bank', accountName: 'Rewards', last4: '2048', balance: 393.57,
  provider: 'plaid', plaidItemId: 'i', plaidItemStatus: 'active', creditLimit: 13400, officialName: null,
  aprs: [{ type: 'purchase', percentage: 24.74, balanceSubjectTo: null, interestCharged: null }],
  lastStatementBalance: null, lastStatementDate: null, minimumPayment: null, nextPaymentDueDate: null,
  lastPaymentAmount: null, lastPaymentDate: null, isOverdue: null, promoAprEndsOn: null, rewardsBalance: null,
  liabilitiesStatus: 'synced', manualFields: [], liabilitiesSyncedAt: null, hasBankData: true,
  terms: null, documents: { count: 0, latestKind: null, latestAt: null },
  closedOn: null, closedSource: null, missingFromBankSince: null, ...over,
});
const debit = (over: Partial<DebitView> = {}): DebitView => ({
  accountId: 'd1', bankName: 'Some Bank', accountName: 'Checking', last4: '4821', balance: 1200,
  spentThisMonth: 300, provider: 'manual', plaidItemStatus: null,
  closedOn: null, closedSource: null, missingFromBankSince: null, ...over,
});
const entryOf = (card: CardView) => buildDeck([card], [])[0];

describe('keyFigures', () => {
  it('credit with a limit → Balance, Available, Next payment; Rewards hidden when null', () => {
    const figs = keyFigures(entryOf(credit()));
    expect(figs.map((f) => f.id)).toEqual(['balance', 'available', 'due']);
    expect(figs[0]).toMatchObject({ label: 'Balance', value: 393.57 });
    expect(figs[1]).toMatchObject({ label: 'Available', value: 13006.43 });
    expect(figs[2]).toMatchObject({ label: 'Next payment', value: null });
    expect(figs[2].text).toBeUndefined();
  });
  it('no limit → Available has a null value for the caller\'s "Add a limit" link', () => {
    expect(keyFigures(entryOf(credit({ creditLimit: null }))).find((f) => f.id === 'available')).toMatchObject({ value: null });
  });
  it('due text combines date and minimum, or shows whichever is known', () => {
    expect(keyFigures(entryOf(credit({ nextPaymentDueDate: '2026-12-20', minimumPayment: 35 }))).find((f) => f.id === 'due')!.text).toBe('Dec 20 · $35.00 min');
    expect(keyFigures(entryOf(credit({ nextPaymentDueDate: '2026-12-20' }))).find((f) => f.id === 'due')!.text).toBe('Dec 20');
    expect(keyFigures(entryOf(credit({ minimumPayment: 35 }))).find((f) => f.id === 'due')!.text).toBe('$35.00 min');
  });
  it('rewards show in green when the bank reports them', () => {
    const r = keyFigures(entryOf(credit({ rewardsBalance: 42.1 }))).find((f) => f.id === 'rewards');
    expect(r).toMatchObject({ label: 'Rewards', value: 42.1, tone: 'green' });
  });
  it('a closed card shows Balance only (plus rewards when any)', () => {
    expect(keyFigures(entryOf(credit({ closedOn: '2026-03-04', closedSource: 'manual', nextPaymentDueDate: '2026-12-20' }))).map((f) => f.id)).toEqual(['balance']);
  });
  it('debit → Balance and Spent this month', () => {
    const figs = keyFigures(buildDeck([], [debit()])[0]);
    expect(figs.map((f) => [f.id, f.label, f.value])).toEqual([['balance', 'Balance', 1200], ['spent', 'Spent this month', 300]]);
  });
});

describe('knownFacts', () => {
  it('lists only known values in order', () => {
    const card = credit({ lastStatementBalance: 412, lastStatementDate: '2026-11-28' });
    expect(knownFacts(card).map((f) => f.text)).toEqual(['Purchase APR 24.74%', 'Statement $412.00 · Nov 28']);
  });
  it('covers every fact when all are known', () => {
    const card = credit({
      aprs: [
        { type: 'purchase', percentage: 24.74, balanceSubjectTo: null, interestCharged: null },
        { type: 'special', percentage: 0, balanceSubjectTo: null, interestCharged: null },
        { type: 'balance_transfer', percentage: 5, balanceSubjectTo: null, interestCharged: null },
        { type: 'cash_advance', percentage: 29.99, balanceSubjectTo: null, interestCharged: null },
      ],
      promoAprEndsOn: '2027-03-04', lastStatementBalance: 412, lastStatementDate: '2026-11-28',
      lastPaymentAmount: 200, lastPaymentDate: '2026-11-20',
    });
    expect(knownFacts(card).map((f) => f.text)).toEqual([
      'Purchase APR 24.74%', 'Promo APR 0% until Mar 4, 2027', 'Balance transfer APR 5%', 'Cash advance APR 29.99%',
      'Statement $412.00 · Nov 28', 'Last payment $200.00 · Nov 20',
    ]);
    expect(knownFacts(card)[0].label).toBe('Purchase APR');
  });
  it('is empty for a bare card', () => {
    expect(knownFacts(credit({ aprs: [] }))).toEqual([]);
  });
});

describe('missingSummary', () => {
  it('counts limit, purchase APR and due date', () => {
    expect(missingSummary(credit({ aprs: [], creditLimit: null }))).toEqual({ count: 3, label: '3 details missing' });
    expect(missingSummary(credit()).label).toBe('1 detail missing');
    expect(missingSummary(credit({ nextPaymentDueDate: '2026-12-20' }))).toBeNull();
  });
});

describe('termsOpenByDefault', () => {
  it('opens when the card has terms or a document', () => {
    expect(termsOpenByDefault(credit())).toBe(false);
    expect(termsOpenByDefault(credit({ terms: kitTerms() }))).toBe(true);
    expect(termsOpenByDefault(credit({ documents: { count: 1, latestKind: 'welcome_kit', latestAt: '2026-12-01' } }))).toBe(true);
  });
});
