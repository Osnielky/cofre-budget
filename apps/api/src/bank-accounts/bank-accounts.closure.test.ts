import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource, Repository } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { User } from '../users/user.entity';
import { BankAccount } from './bank-account.entity';
import { PlaidItem } from '../plaid/plaid-item.entity';
import { Transaction } from '../transactions/transaction.entity';
import { Category } from '../categories/category.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { BankAccountsService } from './bank-accounts.service';

const USER = 'user-1';
let ds: DataSource;
let service: BankAccountsService;
let repo: Repository<BankAccount>;
let creditId: string;

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, BankAccount, PlaidItem, Transaction, Category, ProjectCategory, CategorizationRule],
    synchronize: true,
  });
  await ds.initialize();
  const users = ds.getRepository(User);
  await users.save([users.create({ id: USER, email: 'a@b.c', name: 'A' }), users.create({ id: 'someone-else', email: 'b@b.c', name: 'B' })]);
  repo = ds.getRepository(BankAccount);
  service = new BankAccountsService(repo, ds.getRepository(Transaction), ds.getRepository(PlaidItem), {} as any);
  await repo.save(repo.create({ userId: USER, bankName: 'Chase', accountName: 'Checking', accountType: 'checking', balance: 10 }));
  const credit = await repo.save(repo.create({ userId: USER, bankName: 'BofA', accountName: 'Cash Rewards', accountType: 'credit', balance: 420.5 }));
  creditId = credit.id;
});

describe('account closure', () => {
  it('hides closed accounts unless asked', async () => {
    await repo.update(creditId, { closedOn: '2026-03-04', closedSource: 'manual' });
    expect((await service.findAllByUser(USER)).map((a) => a.accountName)).toEqual(['Checking']);
    expect((await service.findAllByUser(USER, { includeClosed: true })).length).toBe(2);
  });

  it('closes with a date and a default manual source, and reopens with null', async () => {
    const closed = await service.setClosure(creditId, USER, { closedOn: '2026-11-30' });
    expect(closed.closedOn).toBe('2026-11-30');
    expect(closed.closedSource).toBe('manual');
    expect(Number(closed.balance)).toBe(420.5);
    const open = await service.setClosure(creditId, USER, { closedOn: null });
    expect(open.closedOn).toBeNull();
    expect(open.closedSource).toBeNull();
    expect(open.missingFromBankSince).toBeNull();
  });

  it("'bank' source is only accepted when the bank stopped listing it", async () => {
    await expect(service.setClosure(creditId, USER, { closedOn: '2026-11-30', source: 'bank' })).rejects.toBeInstanceOf(BadRequestException);
    await repo.update(creditId, { missingFromBankSince: '2026-11-30' });
    const closed = await service.setClosure(creditId, USER, { closedOn: '2026-11-30', source: 'bank' });
    expect(closed.closedSource).toBe('bank');
    expect(closed.missingFromBankSince).toBeNull();
  });

  it("refuses a future date and another user's account", async () => {
    await expect(service.setClosure(creditId, USER, { closedOn: '2999-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setClosure(creditId, 'someone-else', { closedOn: '2026-11-30' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('still-open clears the stamp and records the dismissal', async () => {
    await repo.update(creditId, { missingFromBankSince: '2026-11-30' });
    const a = await service.markStillOpen(creditId, USER);
    expect(a.missingFromBankSince).toBeNull();
    expect(a.missingDismissedAt).not.toBeNull();
  });
});
