import { describe, expect, it } from 'vitest';
import { footprintSentence, type AccountFootprint } from './footprint';

const f = (over: Partial<AccountFootprint>): AccountFootprint => ({ onAccount: 0, transfers: 0, attributed: 0, total: 0, purchaseTx: false, ...over });

describe('footprintSentence', () => {
  it('is null when the account left nothing behind', () => {
    expect(footprintSentence(f({}))).toBeNull();
  });
  it('names each kind of row and the total', () => {
    expect(footprintSentence(f({ onAccount: 2, transfers: 1, attributed: 3, total: 6 })))
      .toBe('6 transactions in this project are tied to this account: 2 on the account, 1 transfer to or from it, 3 attributed to it.');
    expect(footprintSentence(f({ transfers: 1, total: 1 })))
      .toBe('1 transaction in this project is tied to this account: 1 transfer to or from it.');
  });
  it('mentions the purchase transaction', () => {
    expect(footprintSentence(f({ transfers: 1, total: 1, purchaseTx: true })))
      .toBe('1 transaction in this project is tied to this account: 1 transfer to or from it. One of them is the project\'s purchase / initial deposit.');
  });
});
