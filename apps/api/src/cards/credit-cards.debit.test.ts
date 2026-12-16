import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { NotFoundException } from '@nestjs/common';
import { User } from '../users/user.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { PlaidItem } from '../plaid/plaid-item.entity';
import { Transaction } from '../transactions/transaction.entity';
import { Category } from '../categories/category.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { CreditCardDetail } from './credit-card-detail.entity';
import { CardProfile } from './card-profile.entity';
import { CreditCardsService } from './credit-cards.service';
import { AccountBalanceSnapshot } from '../bank-accounts/account-balance-snapshot.entity';

async function makeDataSource() {
  const ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, BankAccount, PlaidItem, Transaction, Category, ProjectCategory, CategorizationRule, CreditCardDetail, CardProfile, AccountBalanceSnapshot],
    synchronize: true,
  });
  await ds.initialize();
  return ds;
}

const NOW = new Date('2026-10-16T12:00:00Z');

describe('CreditCardsService.listDebitForUser', () => {
  let ds: DataSource;
  let service: CreditCardsService;
  let checking: BankAccount;

  beforeEach(async () => {
    ds = await makeDataSource();
    const users = ds.getRepository(User);
    await users.save(users.create({ id: 'u1', email: 'u1@example.com' }));
    await users.save(users.create({ id: 'u2', email: 'u2@example.com' }));
    const accounts = ds.getRepository(BankAccount);
    checking = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Chase', accountName: 'Total Checking', accountType: 'checking', balance: 2400.5, last4: '7682' }));
    await accounts.save(accounts.create({ userId: 'u1', bankName: 'Chase', accountName: 'Savings', accountType: 'savings', balance: 900 }));
    await accounts.save(accounts.create({ userId: 'u1', bankName: 'BofA', accountName: 'RED BOA', accountType: 'credit', balance: 630 }));
    await accounts.save(accounts.create({ userId: 'u2', bankName: 'Wells', accountName: 'Everyday Checking', accountType: 'checking', balance: 50 }));

    const cats = ds.getRepository(Category);
    const food = await cats.save(cats.create({ userId: 'u1', name: 'Food', icon: '🍔', color: '#F07A3E', type: 'expense' }));
    const transfer = await cats.save(cats.create({ userId: 'u1', name: 'Transfer', icon: '🔁', color: '#999', type: 'transfer' }));
    const savings = await cats.save(cats.create({ userId: 'u1', name: 'Investments', icon: '📈', color: '#4FBF7F', type: 'savings' }));

    const tx = ds.getRepository(Transaction);
    const add = (o: Partial<Transaction>) => tx.save(tx.create({ userId: 'u1', bankAccountId: checking.id, name: 'x', ...o }));
    await add({ name: 'Publix', amount: -80.25, date: '2026-10-03', categoryId: food.id });
    await add({ name: 'Uncategorized buy', amount: -19.75, date: '2026-10-10' });
    await add({ name: 'Paycheck', amount: 2000, date: '2026-10-01' });
    await add({ name: 'To savings', amount: -500, date: '2026-10-04', categoryId: transfer.id });
    await add({ name: 'Brokerage', amount: -300, date: '2026-10-05', categoryId: savings.id });
    await add({ name: 'Last month', amount: -60, date: '2026-09-30', categoryId: food.id });
  });

  function makeService() {
    return new CreditCardsService(
      ds.getRepository(CreditCardDetail), ds.getRepository(CardProfile), ds.getRepository(BankAccount), ds.getRepository(PlaidItem),
      ds.getRepository(Transaction),
    );
  }

  it("lists the user's checking accounts with this month's spending", async () => {
    expect(await makeService().listDebitForUser('u1', NOW)).toEqual([{
      accountId: checking.id, bankName: 'Chase', accountName: 'Total Checking', last4: '7682',
      balance: 2400.5, spentThisMonth: 100, provider: 'manual', plaidItemStatus: null,
      closedOn: null, closedSource: null, missingFromBankSince: null,
    }]);
  });

  it('a checking account with no spending reports 0', async () => {
    const [view] = await makeService().listDebitForUser('u2', NOW);
    expect(view).toMatchObject({ accountName: 'Everyday Checking', spentThisMonth: 0 });
  });

  it('a user with no checking accounts gets an empty list', async () => {
    await ds.getRepository(BankAccount).delete({ userId: 'u2' });
    expect(await makeService().listDebitForUser('u2', NOW)).toEqual([]);
  });
});

describe('GET /cards/:id/activity and closure fields on the views', () => {
  let ds: DataSource;
  let service: CreditCardsService;
  let card: BankAccount;
  let checking: BankAccount;

  beforeEach(async () => {
    ds = await makeDataSource();
    const users = ds.getRepository(User);
    await users.save(users.create({ id: 'u1', email: 'u1@example.com' }));
    const accounts = ds.getRepository(BankAccount);
    card = await accounts.save(accounts.create({ userId: 'u1', bankName: 'BofA', accountName: 'Cash Rewards', accountType: 'credit', balance: 393.57, last4: '3057' }));
    checking = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Chase', accountName: 'Total Checking', accountType: 'checking', balance: 2400.5 }));
    await accounts.save(accounts.create({ userId: 'u1', bankName: 'Chase', accountName: 'Savings', accountType: 'savings', balance: 900 }));
    const cats = ds.getRepository(Category);
    const transfer = await cats.save(cats.create({ userId: 'u1', name: 'Transfer', icon: '🔁', color: '#999', type: 'transfer' }));
    const tx = ds.getRepository(Transaction);
    const add = (o: Partial<Transaction>) => tx.save(tx.create({ userId: 'u1', name: 'x', ...o }));
    await add({ bankAccountId: card.id, name: 'Publix', amount: -40.25, date: '2026-11-03' });
    await add({ bankAccountId: card.id, name: 'Shell', amount: -30, date: '2026-11-18' });
    await add({ bankAccountId: card.id, name: 'Payment', amount: 100, date: '2026-11-20' });
    await add({ bankAccountId: card.id, name: 'Amazon', amount: -9.99, date: '2026-12-01' });
    await add({ bankAccountId: card.id, name: 'Too old', amount: -500, date: '2025-12-20' });
    await add({ bankAccountId: checking.id, name: 'Publix', amount: -80.25, date: '2026-12-03' });
    await add({ bankAccountId: checking.id, name: 'To savings', amount: -500, date: '2026-12-04', categoryId: transfer.id });
    const snaps = ds.getRepository(AccountBalanceSnapshot);
    await snaps.save(snaps.create({ userId: 'u1', bankAccountId: card.id, date: '2026-12-10', balance: '-120.00' }));
    await snaps.save(snaps.create({ userId: 'u1', bankAccountId: card.id, date: '2026-12-15', balance: '393.57' }));
    await snaps.save(snaps.create({ userId: 'u1', bankAccountId: card.id, date: '2025-11-01', balance: '10.00' }));
    const details = ds.getRepository(CreditCardDetail);
    await details.save(details.create({ userId: 'u1', bankAccountId: card.id, creditLimit: 13400, manualFields: [] }));
    service = new CreditCardsService(
      ds.getRepository(CreditCardDetail), ds.getRepository(CardProfile), ds.getRepository(BankAccount), ds.getRepository(PlaidItem),
      ds.getRepository(Transaction), undefined, undefined, ds.getRepository(AccountBalanceSnapshot),
    );
  });

  it('buckets a credit card and returns its snapshots and limit', async () => {
    const a = await service.activityFor('u1', card.id, 12, '2026-12-16');
    expect(a.from).toBe('2026-01-01');
    expect(a.to).toBe('2026-12-16');
    expect(a.months).toHaveLength(12);
    expect(a.months[10]).toEqual({ month: '2026-11', spent: 70.25, paid: 100, count: 3 });
    expect(a.months[11]).toEqual({ month: '2026-12', spent: 9.99, paid: 0, count: 1 });
    expect(a.months[0].count).toBe(0);
    expect(a.balances).toEqual([{ date: '2026-12-10', balance: 120 }, { date: '2026-12-15', balance: 393.57 }]);
    expect(a.creditLimit).toBe(13400);
  });

  it('a checking account skips rows the cash-flow rule excludes and has no limit', async () => {
    const a = await service.activityFor('u1', checking.id, 3, '2026-12-16');
    expect(a.months.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(a.months[2]).toEqual({ month: '2026-12', spent: 80.25, paid: 0, count: 1 });
    expect(a.creditLimit).toBeNull();
  });

  it("404 on another user's account, a savings account, or an unknown id", async () => {
    await expect(service.activityFor('u2', card.id, 12, '2026-12-16')).rejects.toBeInstanceOf(NotFoundException);
    const savings = await ds.getRepository(BankAccount).findOneByOrFail({ accountName: 'Savings' });
    await expect(service.activityFor('u1', savings.id, 12, '2026-12-16')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.activityFor('u1', '00000000-0000-0000-0000-000000000000', 12, '2026-12-16')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('listForUser and listDebitForUser carry closedOn / closedSource / missingFromBankSince', async () => {
    await ds.getRepository(BankAccount).update(card.id, { closedOn: '2026-03-04', closedSource: 'manual' });
    await ds.getRepository(BankAccount).update(checking.id, { missingFromBankSince: '2026-12-01' });
    const [view] = await service.listForUser('u1');
    expect(view).toMatchObject({ closedOn: '2026-03-04', closedSource: 'manual', missingFromBankSince: null });
    const [debit] = await service.listDebitForUser('u1');
    expect(debit).toMatchObject({ closedOn: null, closedSource: null, missingFromBankSince: '2026-12-01' });
  });
});
