/* CardTerms row → the view the API returns. Its own module so credit-cards.service and
   card-terms.service can both import it without importing each other (a module cycle
   crashes the webpack bundle at boot). */
import { CardTerms } from './card-terms.entity';
import type { CardTermsView } from './document-types';

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export function termsView(row: CardTerms): CardTermsView {
  return {
    productName: row.productName ?? null,
    network: row.network ?? null,
    creditLine: num(row.creditLine),
    cashCreditLine: num(row.cashCreditLine),
    rates: row.rates ?? [],
    fees: row.fees ?? [],
    rewards: row.rewards ?? null,
    benefits: row.benefits ?? [],
    gracePeriodDays: row.gracePeriodDays ?? null,
    termsAsOf: row.termsAsOf ?? null,
    choiceCategory: row.choiceCategory ?? null,
    sourceDocumentIds: row.sourceDocumentIds ?? [],
    manualFields: row.manualFields ?? [],
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date(row.updatedAt).toISOString(),
  };
}
