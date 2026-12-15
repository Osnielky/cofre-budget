import { describe, it, expect } from 'vitest';
import { deadlines } from './deadlines.math';
import { kitTerms, TODAY } from './fixture';

describe('deadlines', () => {
  it('lists the transfer window (2027-01-25), the intro end (2028-03-31) and skips past dates', () => {
    const list = deadlines(kitTerms(), TODAY);
    expect(list.map((d) => [d.kind, d.on, d.daysLeft, d.then])).toEqual([
      ['transfer_window_close', '2027-01-25', 41, 'new transfers at 24.74% variable'],
      ['transfer_fee_intro_end', '2027-01-25', 41, '5% fee'],
      ['intro_purchase_end', '2028-03-31', 472, '24.74% variable'],
      ['intro_transfer_end', '2028-03-31', 472, '24.74% variable'],
    ]);
    expect(deadlines(kitTerms(), '2028-04-01')).toEqual([]);
    expect(deadlines(kitTerms(), '2027-02-01').map((d) => d.kind)).toEqual(['intro_purchase_end', 'intro_transfer_end']);
  });
  it('adds the choice-category change date when it was set this month', () => {
    const list = deadlines(kitTerms({ category: 'gas', setOn: '2026-12-01' }), TODAY);
    expect(list[0]).toEqual({ kind: 'choice_change', on: '2027-01-01', daysLeft: 17, then: 'you can change the 3% category' });
    expect(deadlines(kitTerms({ category: 'gas', setOn: '2026-11-20' }), TODAY).some((d) => d.kind === 'choice_change')).toBe(false);
  });
});
