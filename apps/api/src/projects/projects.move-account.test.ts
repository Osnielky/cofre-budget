import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { User } from '../users/user.entity';
import { Project } from './project.entity';
import { ProjectCategory } from './project-category.entity';
import { ProjectAccount } from './project-account.entity';
import { Transaction } from '../transactions/transaction.entity';
import { Category } from '../categories/category.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { ProjectsService } from './projects.service';

let ds: DataSource;
let service: ProjectsService;
let schwab: BankAccount;
let checking: BankAccount;

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, Project, ProjectCategory, ProjectAccount, Transaction, Category, BankAccount, CategorizationRule],
    synchronize: true,
  });
  await ds.initialize();
  const users = ds.getRepository(User);
  await users.save(users.create({ id: 'u1', email: 'u1@example.com' }));
  await users.save(users.create({ id: 'u2', email: 'u2@example.com' }));
  const accounts = ds.getRepository(BankAccount);
  schwab = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Charles Schwab', accountName: 'Individual', accountType: 'investment', balance: 1, provider: 'plaid' }));
  checking = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Chase', accountName: 'Checking', accountType: 'checking', balance: 1 }));
  service = new ProjectsService(ds.getRepository(Project), ds.getRepository(ProjectCategory), ds.getRepository(Transaction), ds.getRepository(BankAccount), ds.getRepository(ProjectAccount));
});

describe('investing projects follow accounts', () => {
  it('an investing project follows an investment account with broker / active defaults, whatever the provider', async () => {
    const manual = await ds.getRepository(BankAccount).save(ds.getRepository(BankAccount).create({ userId: 'u1', bankName: 'Fidelity', accountName: 'Roth IRA', accountType: 'investment', balance: 0, provider: 'manual' }));
    const project = await service.create('u1', { name: 'Long term', type: 'investing', bankAccountIds: [schwab.id, manual.id] });
    expect(project.accounts.map((a) => [a.id, a.kind, a.status])).toEqual([[schwab.id, 'broker', 'active'], [manual.id, 'broker', 'active']]);
  });

  it('a vehicle project still cannot follow an account', async () => {
    await expect(service.create('u1', { name: 'Civic', type: 'vehicle', bankAccountIds: [schwab.id] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('closes as terminated', async () => {
    const project = await service.create('u1', { name: 'Long term', type: 'investing' });
    const closed = await service.update(project.id, 'u1', { status: 'terminated' });
    expect(closed.status).toBe('terminated');
    await expect(service.update(project.id, 'u1', { status: 'sold' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('moving a followed account between projects', () => {
  const attributed = async (projectId: string, tradingAccountId: string) => {
    const txs = ds.getRepository(Transaction);
    return txs.save(txs.create({ userId: 'u1', bankAccountId: checking.id, source: 'manual', amount: -25, name: 'Eval fee', date: '2026-10-05', projectId, tradingAccountId }));
  };

  it('moves the link to an existing project, keeps its metadata and clears attributions under the source', async () => {
    const trading = await service.create('u1', { name: 'Trading', type: 'trading', bankAccountIds: [schwab.id] });
    await service.updateAccountMeta(trading.id, schwab.id, 'u1', { notes: 'my broker', startedAt: '2026-01-15' });
    const investing = await service.create('u1', { name: 'Investing', type: 'investing' });
    const tx = await attributed(trading.id, schwab.id);

    const target = await service.moveAccount(trading.id, schwab.id, 'u1', { targetProjectId: investing.id });

    expect(target.id).toBe(investing.id);
    expect(target.accounts.map((a) => [a.id, a.kind, a.status, a.notes, a.startedAt])).toEqual([[schwab.id, 'broker', 'active', 'my broker', '2026-01-15']]);
    expect((await service.findOne(trading.id, 'u1')).accounts).toEqual([]);
    expect(await ds.getRepository(ProjectAccount).count()).toBe(1);
    const after = await ds.getRepository(Transaction).findOneByOrFail({ id: tx.id });
    expect(after.tradingAccountId).toBeNull();
    expect(after.projectId).toBe(trading.id);
  });

  it('creates the target project on the fly', async () => {
    const trading = await service.create('u1', { name: 'Trading', type: 'trading', bankAccountIds: [schwab.id] });
    const target = await service.moveAccount(trading.id, schwab.id, 'u1', { newProject: { name: 'Schwab holdings', type: 'investing' } });
    expect(target).toMatchObject({ name: 'Schwab holdings', type: 'investing', status: 'active', icon: '🌱' });
    expect(target.accounts.map((a) => a.id)).toEqual([schwab.id]);
    expect(await ds.getRepository(Project).count()).toBe(2);
  });

  it('refuses a target that is not a following type, another user\'s project, the same project, or a missing link', async () => {
    const trading = await service.create('u1', { name: 'Trading', type: 'trading', bankAccountIds: [schwab.id] });
    const car = await service.create('u1', { name: 'Civic', type: 'vehicle' });
    await expect(service.moveAccount(trading.id, schwab.id, 'u1', { targetProjectId: car.id })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.moveAccount(trading.id, schwab.id, 'u1', { newProject: { name: 'x', type: 'vehicle' as never } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.moveAccount(trading.id, schwab.id, 'u1', { targetProjectId: trading.id })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.moveAccount(trading.id, checking.id, 'u1', { newProject: { name: 'x', type: 'investing' } })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.moveAccount(trading.id, schwab.id, 'u2', { newProject: { name: 'x', type: 'investing' } })).rejects.toThrow();
    await expect(service.moveAccount(trading.id, schwab.id, 'u1', { newProject: { name: '   ', type: 'investing' } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.moveAccount(trading.id, schwab.id, 'u1', {})).rejects.toBeInstanceOf(BadRequestException);
    // Nothing moved and nothing was created.
    expect((await service.findOne(trading.id, 'u1')).accounts.map((a) => a.id)).toEqual([schwab.id]);
    expect(await ds.getRepository(Project).count()).toBe(2);
  });
});
