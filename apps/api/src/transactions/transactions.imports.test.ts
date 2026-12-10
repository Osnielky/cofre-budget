import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { NotFoundException } from '@nestjs/common';
import { User } from '../users/user.entity';
import { Transaction } from './transaction.entity';
import { CsvImport } from './csv-import.entity';
import { Category } from '../categories/category.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { Project } from '../projects/project.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { TransactionsService, type CsvRow } from './transactions.service';

/* Every CSV import leaves a record — which account, which file, which dates, how
   many rows — and stamps the rows it created, so the ledger can show exactly one
   import and the whole batch can be removed again in one go. */

let ds: DataSource;
let service: TransactionsService;
let USER_ID = '';
let OTHER_ID = '';
let card: BankAccount;
const debts = { removePaymentByTransaction: vi.fn(async () => undefined) };

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, Transaction, CsvImport, Category, BankAccount, Project, ProjectCategory, CategorizationRule],
    synchronize: true,
  });
  await ds.initialize();
  debts.removePaymentByTransaction.mockClear();
  service = new TransactionsService(
    ds.getRepository(Transaction), ds.getRepository(BankAccount), ds.getRepository(ProjectCategory), ds.getRepository(Project),
    debts as any, { getActiveRules: vi.fn(async () => []), matchRule: vi.fn(() => null) } as any,
    ds.getRepository(Category), ds.getRepository(CsvImport),
  );
  const users = ds.getRepository(User);
  USER_ID = (await users.save(users.create({ email: 'a@example.com' }))).id;
  OTHER_ID = (await users.save(users.create({ email: 'b@example.com' }))).id;
  const accounts = ds.getRepository(BankAccount);
  card = await accounts.save(accounts.create({ userId: USER_ID, bankName: 'Bank of America', accountName: 'Credit ••1372', accountType: 'credit', color: '#000', currency: 'USD', balance: 0 }));
});

const row = (ref: string, date: string, amount = -34.35, name = 'PUBLIX'): CsvRow => ({ date, referenceNumber: ref, name, amount });

describe('import records', () => {
  it('an import creates a record with the file, the date range and the counts, and stamps its rows', async () => {
    const first = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23'), row('R2', '2026-09-02')], undefined, { fileName: 'stmt-sep.csv' });
    expect(first.imported).toBe(2);
    expect(first.importId).toBeTruthy();

    const rec = await ds.getRepository(CsvImport).findOneByOrFail({ id: first.importId });
    expect(rec).toMatchObject({ userId: USER_ID, bankAccountId: card.id, fileName: 'stmt-sep.csv', fromDate: '2026-09-02', toDate: '2026-09-23', imported: 2, skipped: 0 });
    const rows = await ds.getRepository(Transaction).find({ where: { userId: USER_ID } });
    expect(rows.map((r) => r.importId)).toEqual([first.importId, first.importId]);
  });

  it('a later chunk of the same import adds to the counts and widens the range', async () => {
    const first = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23')], undefined, { fileName: 'stmt.csv' });
    const second = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23'), row('R3', '2026-10-04')], undefined, { importId: first.importId });
    expect(second.importId).toBe(first.importId);
    const rec = await ds.getRepository(CsvImport).findOneByOrFail({ id: first.importId });
    expect(rec).toMatchObject({ fromDate: '2026-09-23', toDate: '2026-10-04', imported: 2, skipped: 1 });
    expect(await ds.getRepository(CsvImport).count()).toBe(1);
  });

  it('lists the account\'s imports newest first with how many of their rows are still there', async () => {
    const a = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23'), row('R2', '2026-09-24')], undefined, { fileName: 'a.csv' });
    await ds.getRepository(CsvImport).update(a.importId, { createdAt: new Date('2026-09-01T00:00:00Z') });
    const b = await service.importCsv(USER_ID, card.id, [row('R3', '2026-10-01')], undefined, { fileName: 'b.csv' });
    // the user deleted one of a's rows by hand
    await ds.getRepository(Transaction).delete({ externalId: 'csv_R2' });
    // another user's import is never listed
    const otherCard = await ds.getRepository(BankAccount).save(ds.getRepository(BankAccount).create({ userId: OTHER_ID, bankName: 'X', accountName: 'Y', accountType: 'checking', color: '#000', currency: 'USD', balance: 0 }));
    await service.importCsv(OTHER_ID, otherCard.id, [row('R9', '2026-10-01')], undefined, { fileName: 'other.csv' });

    const list = await service.listImports(USER_ID, card.id);
    expect(list.map((i) => i.fileName)).toEqual(['b.csv', 'a.csv']);
    expect(list[0]).toMatchObject({ id: b.importId, imported: 1, remaining: 1 });
    expect(list[1]).toMatchObject({ id: a.importId, imported: 2, remaining: 1, fromDate: '2026-09-23', toDate: '2026-09-24' });
    expect(await service.listImports(USER_ID)).toHaveLength(2);
  });

  it('undo removes exactly the import\'s rows — split children and debt payments included — and the record', async () => {
    const other = await service.importCsv(USER_ID, card.id, [row('R0', '2026-08-01', -10)], undefined, { fileName: 'july.csv' });
    const target = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23', -50), row('R2', '2026-09-24', -30)], undefined, { fileName: 'sep.csv' });
    const txRepo = ds.getRepository(Transaction);
    const manual = await txRepo.save(txRepo.create({ userId: USER_ID, bankAccountId: card.id, name: 'BY HAND', amount: -5, date: '2026-09-25', source: 'manual', pending: false, isSplitParent: false }));
    // the user split one imported row and linked the other to a debt
    const parent = await txRepo.findOneByOrFail({ externalId: 'csv_R1' });
    parent.isSplitParent = true; await txRepo.save(parent);
    const child = await txRepo.save(txRepo.create({ userId: USER_ID, bankAccountId: card.id, name: 'PUBLIX', amount: -50, date: '2026-09-23', source: 'manual', pending: false, isSplitParent: false, parentId: parent.id }));
    const paid = await txRepo.findOneByOrFail({ externalId: 'csv_R2' });
    paid.debtId = 'debt-1'; await txRepo.save(paid);

    const result = await service.undoImport(USER_ID, target.importId);

    expect(result.removed).toBe(2);
    const left = await txRepo.find({ where: { userId: USER_ID } });
    expect(left.map((t) => t.name).sort()).toEqual(['BY HAND', 'PUBLIX']);
    expect(left.find((t) => t.name === 'PUBLIX')!.importId).toBe(other.importId);
    expect(await txRepo.findOneBy({ id: child.id })).toBeNull();
    expect(debts.removePaymentByTransaction).toHaveBeenCalledWith(paid.id);
    expect(await ds.getRepository(CsvImport).findOneBy({ id: target.importId })).toBeNull();
    expect(await ds.getRepository(CsvImport).count()).toBe(1);
    // a credit card's balance is what the remaining rows say is owed: 10 (july) + 5 (by hand)
    expect(Number((await ds.getRepository(BankAccount).findOneByOrFail({ id: card.id })).balance)).toBe(15);
  });

  it('undo of another user\'s import is a 404 and removes nothing', async () => {
    const mine = await service.importCsv(USER_ID, card.id, [row('R1', '2026-09-23')], undefined, { fileName: 'a.csv' });
    await expect(service.undoImport(OTHER_ID, mine.importId)).rejects.toBeInstanceOf(NotFoundException);
    expect(await ds.getRepository(Transaction).count()).toBe(1);
  });
});
