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
import { todayKey } from '../bank-accounts/balance-history.service';

/* An account the bank stopped listing (closed at the bank, or left unticked in Plaid's
   account selection): every sync path stamps it as missing, a later listing clears the
   stamp, and closed or dismissed accounts are left alone. */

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
const CARD = { account_id: 'plaid-card', name: 'Cash Rewards', mask: '9876', subtype: 'credit card', balances: { current: 12.34, iso_currency_code: 'USD' } };

function makeService(opts: { live?: unknown[] | Error; cached?: unknown[] }) {
  const service = new PlaidService(
    { get: (k: string, d?: string) => ({ PLAID_ENV: 'sandbox', JWT_SECRET: SECRET } as Record<string, string>)[k] ?? d } as any,
    ds.getRepository(PlaidItem), ds.getRepository(BankAccount), ds.getRepository(Transaction), ds.getRepository(User),
    { getActiveRules: async () => [], matchRule: () => null } as any,
    { applyPlaidReport: async () => undefined } as any,
    ds.getRepository(TransactionTombstone),
  );
  const calls = { live: 0, cached: 0 };
  (service as any).client = {
    transactionsSync: async () => ({ data: { added: [], modified: [], removed: [], next_cursor: 'cursor-after', has_more: false } }),
    accountsBalanceGet: async () => { calls.live++; if (opts.live instanceof Error) throw opts.live; return { data: { accounts: opts.live ?? [] } }; },
    accountsGet: async () => { calls.cached++; return { data: { accounts: opts.cached ?? [] } }; },
    liabilitiesGet: async () => ({ data: { accounts: [], liabilities: { credit: [], mortgage: null, student: null } } }),
  };
  return { service, calls };
}

async function seed() {
  const items = ds.getRepository(PlaidItem);
  const accounts = ds.getRepository(BankAccount);
  const item = await items.save(items.create({
    userId: 'user-1', itemId: 'item-bofa', institutionId: 'ins_bofa', institutionName: 'Bank of America',
    accessToken: encryptToken('access-token', deriveKey(SECRET)), cursor: 'cursor-old',
  }));
  const checking = await accounts.save(accounts.create({
    userId: 'user-1', bankName: 'Bank of America', accountName: 'Adv Plus Banking', accountType: 'checking',
    balance: 100, currency: 'USD', color: '#000', provider: 'plaid', plaidItemId: item.id, plaidAccountId: 'plaid-chk', last4: '1234',
  }));
  const card = await accounts.save(accounts.create({
    userId: 'user-1', bankName: 'Bank of America', accountName: 'Cash Rewards', accountType: 'credit',
    balance: 50, currency: 'USD', color: '#000', provider: 'plaid', plaidItemId: item.id, plaidAccountId: 'plaid-card', last4: '9876',
  }));
  return { item, checking, card };
}

const reload = (id: string) => ds.getRepository(BankAccount).findOneByOrFail({ id });

describe('PlaidService missing-account detection', () => {
  it('syncItem stamps missingFromBankSince on an account the live balance list lacks', async () => {
    const { item, checking, card } = await seed();
    const { service } = makeService({ live: [CHECKING] });
    await service.syncItem(item.id, 'user-1');
    expect((await reload(card.id)).missingFromBankSince).toBe(todayKey());
    expect((await reload(checking.id)).missingFromBankSince).toBeNull();
  });

  it('a later sync that lists it again clears the stamp and the dismissal', async () => {
    const { item, card } = await seed();
    await ds.getRepository(BankAccount).update(card.id, { missingFromBankSince: '2026-12-01', missingDismissedAt: new Date() });
    const { service } = makeService({ live: [CHECKING, CARD] });
    await service.syncItem(item.id, 'user-1');
    const row = await reload(card.id);
    expect(row.missingFromBankSince).toBeNull();
    expect(row.missingDismissedAt).toBeNull();
  });

  it('a dismissed account is not stamped again while still missing', async () => {
    const { item, card } = await seed();
    await ds.getRepository(BankAccount).update(card.id, { missingDismissedAt: new Date() });
    const { service } = makeService({ live: [CHECKING] });
    await service.syncItem(item.id, 'user-1');
    expect((await reload(card.id)).missingFromBankSince).toBeNull();
  });

  it('a closed account keeps getting its balance and is never stamped', async () => {
    const { item, card } = await seed();
    await ds.getRepository(BankAccount).update(card.id, { closedOn: '2026-11-30', closedSource: 'manual' });
    await makeService({ live: [CHECKING, CARD] }).service.syncItem(item.id, 'user-1');
    expect(Number((await reload(card.id)).balance)).toBe(12.34);
    await makeService({ live: [CHECKING] }).service.syncItem(item.id, 'user-1');
    expect((await reload(card.id)).missingFromBankSince).toBeNull();
  });

  it('an empty or failed balance response stamps nothing', async () => {
    const { item, card } = await seed();
    await makeService({ live: [] }).service.syncItem(item.id, 'user-1');
    expect((await reload(card.id)).missingFromBankSince).toBeNull();
    await expect(makeService({ live: new Error('PRODUCT_NOT_READY') }).service.syncItem(item.id, 'user-1')).rejects.toThrow();
    expect((await reload(card.id)).missingFromBankSince).toBeNull();
  });

  it('the webhook path reads /accounts/get and detects too', async () => {
    const { item, checking, card } = await seed();
    const { service, calls } = makeService({ cached: [{ ...CHECKING, balances: { current: 2600, iso_currency_code: 'USD' } }] });
    await service.syncByExternalItemId(item.itemId);
    expect(calls).toEqual({ live: 0, cached: 1 });
    expect((await reload(card.id)).missingFromBankSince).toBe(todayKey());
    expect(Number((await reload(checking.id)).balance)).toBe(2600);
  });

  it('resyncItemFromScratch goes through the same step', async () => {
    const { item, card } = await seed();
    const { service } = makeService({ live: [CHECKING] });
    await service.resyncItemFromScratch(item.id, 'user-1');
    expect((await reload(card.id)).missingFromBankSince).toBe(todayKey());
  });
});
