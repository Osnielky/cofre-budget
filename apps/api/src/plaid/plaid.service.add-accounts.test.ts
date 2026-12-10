import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { PlaidItem } from './plaid-item.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { Transaction } from '../transactions/transaction.entity';
import { TransactionTombstone } from '../transactions/transaction-tombstone.entity';
import { User } from '../users/user.entity';
import { Category } from '../categories/category.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { PlaidService } from './plaid.service';
import { encryptToken, deriveKey } from '../common/token-crypto.util';

/* A card opened after the bank was connected: Plaid lists it on the Item (after
   update mode with account selection, or on its own at some banks) but Cofre only
   ever created account rows at the first exchange. */

const SECRET = 'test-secret-at-least-this-long';
let ds: DataSource;

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [PlaidItem, BankAccount, Transaction, TransactionTombstone, User, Category, ProjectCategory, CategorizationRule],
    synchronize: true,
  });
  await ds.initialize();
  await ds.getRepository(User).save(ds.getRepository(User).create({ id: 'user-1', email: 'user-1@example.com', plaidUserId: 'plaid-user-1' }));
});

const CHECKING = { account_id: 'plaid-chk', name: 'Adv Plus Banking', mask: '1234', subtype: 'checking', balances: { current: 2500, iso_currency_code: 'USD' } };
const NEW_CARD = { account_id: 'plaid-card', name: 'Customized Cash Rewards', mask: '9876', subtype: 'credit card', balances: { current: 120.5, iso_currency_code: 'USD' } };

function makeService(plaidAccounts: unknown[], linkCalls: unknown[] = []) {
  const service = new PlaidService(
    { get: (k: string, d?: string) => ({ PLAID_ENV: 'sandbox', JWT_SECRET: SECRET } as Record<string, string>)[k] ?? d } as any,
    ds.getRepository(PlaidItem), ds.getRepository(BankAccount), ds.getRepository(Transaction), ds.getRepository(User),
    { getActiveRules: async () => [], matchRule: () => null } as any,
    { applyPlaidReport: async () => undefined } as any,
    ds.getRepository(TransactionTombstone),
  );
  (service as any).client = {
    transactionsSync: async () => ({ data: { added: [], modified: [], removed: [], next_cursor: 'cursor-after', has_more: false } }),
    accountsBalanceGet: async () => ({ data: { accounts: plaidAccounts } }),
    liabilitiesGet: async () => ({ data: { accounts: [], liabilities: { credit: [], mortgage: null, student: null } } }),
    linkTokenCreate: async (req: unknown) => { linkCalls.push(req); return { data: { link_token: 'link-update' } }; },
  };
  return service;
}

async function seedItem(withChecking = true) {
  const item = await ds.getRepository(PlaidItem).save(ds.getRepository(PlaidItem).create({
    userId: 'user-1', itemId: 'item-bofa', institutionId: 'ins_bofa', institutionName: 'Bank of America',
    accessToken: encryptToken('access-token', deriveKey(SECRET)), cursor: 'cursor-old',
  }));
  if (!withChecking) return { item };
  const account = await ds.getRepository(BankAccount).save(ds.getRepository(BankAccount).create({
    userId: 'user-1', bankName: 'Bank of America', accountName: 'Adv Plus Banking', accountType: 'checking',
    balance: 100, currency: 'USD', color: '#000', provider: 'plaid', plaidItemId: item.id, plaidAccountId: 'plaid-chk', last4: '1234',
  }));
  return { item, account };
}

describe('adding accounts that appeared after the bank was connected', () => {
  it('the add-accounts link token runs update mode with account selection on the item', async () => {
    const { item } = await seedItem();
    const calls: any[] = [];
    const service = makeService([CHECKING], calls);
    expect(await service.createAddAccountsLinkToken('user-1', item.id)).toBe('link-update');
    expect(calls[0]).toMatchObject({ access_token: 'access-token', update: { account_selection_enabled: true } });
  });

  it('completeAddAccounts creates a row for each Plaid account the item did not have, keeps the rest, and clears the flag', async () => {
    const { item, account } = await seedItem();
    await ds.getRepository(PlaidItem).update(item.id, { newAccountsAvailable: true });
    const service = makeService([CHECKING, NEW_CARD]);

    const result = await service.completeAddAccounts(item.id, 'user-1');

    expect(result.added.map((a) => a.accountName)).toEqual(['Customized Cash Rewards']);
    expect(result.added[0]).toMatchObject({ accountType: 'credit', balance: 120.5, last4: '9876', provider: 'plaid', plaidItemId: item.id, plaidAccountId: 'plaid-card', bankName: 'Bank of America' });
    const rows = await ds.getRepository(BankAccount).find({ where: { plaidItemId: item.id }, order: { createdAt: 'ASC' } });
    expect(rows).toHaveLength(2);
    expect(rows[0].id).toBe(account!.id);
    expect((await ds.getRepository(PlaidItem).findOneBy({ id: item.id }))!.newAccountsAvailable).toBe(false);
  });

  it('completeAddAccounts with nothing new adds nothing and says so', async () => {
    const { item } = await seedItem();
    const service = makeService([CHECKING]);
    expect((await service.completeAddAccounts(item.id, 'user-1')).added).toEqual([]);
    expect(await ds.getRepository(BankAccount).count()).toBe(1);
  });

  it('an ordinary sync adopts an account Plaid added to a connected bank on its own', async () => {
    const { item } = await seedItem();
    const service = makeService([CHECKING, NEW_CARD]);
    await service.syncItem(item.id, 'user-1');
    const names = (await ds.getRepository(BankAccount).find({ where: { plaidItemId: item.id } })).map((a) => a.accountName).sort();
    expect(names).toEqual(['Adv Plus Banking', 'Customized Cash Rewards']);
  });

  it('a sync on a bank still in the review dialog (no accounts yet) creates nothing — the user is choosing merges', async () => {
    const { item } = await seedItem(false);
    const service = makeService([CHECKING, NEW_CARD]);
    await service.syncItem(item.id, 'user-1');
    expect(await ds.getRepository(BankAccount).count()).toBe(0);
  });

  it('the NEW_ACCOUNTS_AVAILABLE webhook flags the item by its Plaid id', async () => {
    const { item } = await seedItem();
    const service = makeService([CHECKING]);
    await service.markNewAccountsAvailable('item-bofa');
    expect((await ds.getRepository(PlaidItem).findOneBy({ id: item.id }))!.newAccountsAvailable).toBe(true);
    await service.markNewAccountsAvailable('item-unknown'); // never throws
  });
});
