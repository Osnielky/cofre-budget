import { describe, it, expect } from 'vitest';
import { addAccountsNotice } from './addAccounts';

describe('addAccountsNotice', () => {
  it('names the one account that was added and its type', () => {
    expect(addAccountsNotice([{ accountName: 'Customized Cash Rewards', accountType: 'credit' }], 'Bank of America'))
      .toBe('Added Customized Cash Rewards (Credit Card) from Bank of America. Its transactions are syncing now.');
  });
  it('lists several', () => {
    expect(addAccountsNotice([{ accountName: 'Rewards Card', accountType: 'credit' }, { accountName: 'Savings', accountType: 'savings' }], 'Chase'))
      .toBe('Added 2 accounts from Chase: Rewards Card, Savings. Their transactions are syncing now.');
  });
  it('says what to do when nothing was ticked', () => {
    expect(addAccountsNotice([], 'Bank of America'))
      .toBe("No new accounts were added from Bank of America. In the bank's screen, tick the new account so Plaid shares it with Cofre.");
  });
});
