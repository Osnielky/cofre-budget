/* Test-only: the welcome-kit terms as the API returns them. */
import type { CardTermsView, ChoiceCategory } from './types';

export function kitTerms(choice: ChoiceCategory | null = null): CardTermsView {
  return {
    productName: 'Customized Cash Rewards', network: 'visa', creditLine: 6000, cashCreditLine: 1200,
    rates: [
      { kind: 'purchase', apr: 24.74, variable: true, label: null, intro: { apr: 0, endsOn: '2028-03-31', endsText: 'statement closing date in March 2028', offerId: null, postingBy: null } },
      { kind: 'balance_transfer', apr: 24.74, variable: true, label: null, intro: { apr: 0, endsOn: '2028-03-31', endsText: null, offerId: null, postingBy: '2027-01-25' } },
      { kind: 'cash_advance', apr: 27.74, variable: true, label: 'Direct deposit and check cash advances', intro: null },
      { kind: 'cash_advance', apr: 29.49, variable: true, label: 'Bank cash advances', intro: null },
      { kind: 'penalty', apr: 29.99, variable: true, label: null, intro: null },
    ],
    fees: [
      { kind: 'balance_transfer', pct: 5, min: null, max: null, flat: null, introPct: 3, introUntil: '2027-01-25', note: null },
      { kind: 'cash_advance', pct: 5, min: null, max: null, flat: null, introPct: null, introUntil: null, note: null },
      { kind: 'foreign_transaction', pct: 3, min: null, max: null, flat: null, introPct: null, introUntil: null, note: null },
      { kind: 'late_payment', pct: null, min: null, max: 41, flat: null, introPct: null, introUntil: null, note: null },
    ],
    rewards: {
      unit: 'cashback', pointValueCents: 1, base: { rate: 1 },
      tiers: [
        { rate: 3, categories: ['gas', 'online_retail', 'dining', 'travel', 'drugstore', 'home_improvement'], choice: true, cap: { amount: 2500, period: 'quarter', sharedWith: [1] } },
        { rate: 2, categories: ['groceries', 'wholesale'], choice: false, cap: { amount: 2500, period: 'quarter', sharedWith: [0] } },
      ],
      exclusions: [], bonusProgram: null,
    },
    benefits: [{ kind: 'extended_warranty', summary: 'Doubles the warranty' }],
    gracePeriodDays: 25, termsAsOf: '2026-11-26',
    choiceCategory: choice, sourceDocumentIds: ['d1'], manualFields: [], updatedAt: '2026-12-01T00:00:00.000Z',
  };
}
