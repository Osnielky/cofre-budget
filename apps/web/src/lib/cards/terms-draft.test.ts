import { describe, expect, it } from 'vitest';
import { kitTerms } from './terms.fixture';
import { toDraft, fromDraft, emptyDraft } from './terms-draft';

describe('terms draft', () => {
  it('round-trips a card’s terms through the editable draft', () => {
    const terms = kitTerms();
    const { terms: back, errors } = fromDraft(toDraft(terms));
    expect(errors).toEqual([]);
    const { choiceCategory: _c, sourceDocumentIds: _s, manualFields: _m, updatedAt: _u, ...input } = terms;
    expect(back).toEqual(input);
  });
  it('reads "" as null and rejects a value that is not a number', () => {
    const draft = toDraft(kitTerms());
    draft.creditLine = '';
    draft.rates[0].apr = 'abc';
    const { terms, errors } = fromDraft(draft);
    expect(terms?.creditLine ?? null).toBeNull();
    expect(errors.some((e) => /rate/i.test(e))).toBe(true);
  });
  it('starts a hand-entered card from an empty draft', () => {
    const { terms, errors } = fromDraft(emptyDraft());
    expect(errors).toEqual([]);
    expect(terms).toMatchObject({ productName: null, rates: [], fees: [], rewards: null, benefits: [] });
  });
});
