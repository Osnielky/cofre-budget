import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { User } from '../users/user.entity';
import { BankAccount } from './bank-account.entity';
import { AccountBalanceSnapshot } from './account-balance-snapshot.entity';
import { BalanceHistoryService } from './balance-history.service';

const USER = 'user-1';
let ds: DataSource;
let service: BalanceHistoryService;
let account: BankAccount;

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, BankAccount, AccountBalanceSnapshot],
    synchronize: true,
  });
  await ds.initialize();
  const users = ds.getRepository(User);
  await users.save(users.create({ id: USER, email: 'a@b.c', name: 'A' }));
  const accounts = ds.getRepository(BankAccount);
  account = await accounts.save(accounts.create({ userId: USER, bankName: 'Schwab', accountName: 'Individual', accountType: 'investment', balance: 1000, currency: 'USD', provider: 'manual' }));
  service = new BalanceHistoryService(ds.getRepository(AccountBalanceSnapshot));
});

describe('BalanceHistoryService.record', () => {
  it('writes one row per account per day and the last write of the day wins', async () => {
    await service.record([account], '2026-12-02');
    account.balance = 1250;
    await service.record([account], '2026-12-02');
    const rows = await ds.getRepository(AccountBalanceSnapshot).find();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: USER, bankAccountId: account.id, date: '2026-12-02' });
    expect(Number(rows[0].balance)).toBe(1250);
  });

  it('keeps one row per day across days', async () => {
    await service.record([account], '2026-12-01');
    account.balance = 1100;
    await service.record([account], '2026-12-02');
    const history = await service.history([account.id]);
    expect(history.map((s) => [s.date, Number(s.balance)])).toEqual([['2026-12-01', 1000], ['2026-12-02', 1100]]);
  });

  it('records nothing for an empty list', async () => {
    await service.record([], '2026-12-02');
    expect(await ds.getRepository(AccountBalanceSnapshot).count()).toBe(0);
  });

  it('follows the account when it is deleted', async () => {
    await service.record([account], '2026-12-02');
    await ds.getRepository(BankAccount).remove(account);
    expect(await ds.getRepository(AccountBalanceSnapshot).count()).toBe(0);
  });
});
