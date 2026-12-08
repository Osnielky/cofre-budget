import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { User } from '../users/user.entity';
import { Transaction } from '../transactions/transaction.entity';
import { Category } from '../categories/category.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { Project } from '../projects/project.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { ProjectAccount } from '../projects/project-account.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';
import { InvestmentsService } from './investments.service';
import type { PlaidService } from '../plaid/plaid.service';

/* GET /investments/holdings: the broker's live positions for connected accounts, the
   engine's lots at cost for the rest, one Plaid call per item however many accounts
   share it. The Plaid side is a fake; mapping is covered in plaid/holdings.mapper.test.ts. */

let ds: DataSource;
let schwab: BankAccount;
let ira: BankAccount;
let futures: BankAccount;
let project: Project;
let calls: { itemId: string; refresh: boolean }[];
let fetchAnswer: Awaited<ReturnType<PlaidService['fetchHoldings']>>;

const fakePlaid = {
  async fetchHoldings(itemId: string, _userId: string, refresh = false) { calls.push({ itemId, refresh }); return fetchAnswer; },
} as unknown as PlaidService;

beforeEach(async () => {
  ds = new DataSource({
    type: 'better-sqlite3', database: ':memory:', dropSchema: true,
    entities: [User, Transaction, Category, BankAccount, Project, ProjectCategory, ProjectAccount, CategorizationRule],
    synchronize: true,
  });
  await ds.initialize();
  const users = ds.getRepository(User);
  await users.save(users.create({ id: 'u1', email: 'u1@example.com' }));
  const accounts = ds.getRepository(BankAccount);
  schwab = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Charles Schwab', accountName: 'Individual', accountType: 'investment', balance: 6442.5, provider: 'plaid', plaidItemId: 'item-1', plaidAccountId: 'acc_schwab' }));
  ira = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Charles Schwab', accountName: 'Roth IRA', accountType: 'investment', balance: 1000, provider: 'plaid', plaidItemId: 'item-1', plaidAccountId: 'acc_ira' }));
  futures = await accounts.save(accounts.create({ userId: 'u1', bankName: 'Apex Trader Funding', accountName: 'NQ 50K', accountType: 'investment', balance: 50000, provider: 'manual' }));
  const tx = ds.getRepository(Transaction);
  await tx.save(tx.create({ userId: 'u1', bankAccountId: schwab.id, name: 'BUY VTI', amount: -2401.2, date: '2026-10-12', plaidCategory: ['buy', 'buy'], symbol: 'VTI', securityName: 'Vanguard Total Stock Market ETF', quantity: 10, price: 240.12 }));
  await tx.save(tx.create({ userId: 'u1', bankAccountId: futures.id, name: 'BUY MNQ', amount: -200, date: '2026-10-05', plaidCategory: ['buy', 'buy'], symbol: 'MNQ', quantity: 2, price: 100 }));
  const projects = ds.getRepository(Project);
  project = await projects.save(projects.create({ userId: 'u1', name: 'Holdings', type: 'investing', icon: '🌱', purchasePrice: 0, status: 'active' }));
  const links = ds.getRepository(ProjectAccount);
  for (const a of [schwab, ira, futures]) await links.save(links.create({ userId: 'u1', projectId: project.id, bankAccountId: a.id }));
  calls = [];
  fetchAnswer = {
    byPlaidAccountId: new Map([
      ['acc_schwab', { cash: 500, positions: [
        { symbol: 'SOXL', name: 'Direxion Daily Semiconductor Bull 3X', type: 'etf', quantity: 100, price: 28.4, priceAsOf: '2026-12-08', value: 2840, costBasis: 3100 },
        { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF', type: 'etf', quantity: 10, price: 310.25, priceAsOf: '2026-12-08', value: 3102.5, costBasis: null },
      ] }],
      ['acc_ira', { cash: 1000, positions: [] }],
    ]),
    asOf: '2026-12-08T15:00:00.000Z',
    lastSync: new Date('2026-12-08T14:00:00.000Z'),
  };
});

function service(plaid: PlaidService | null = fakePlaid) {
  return new InvestmentsService(ds.getRepository(Transaction), ds.getRepository(BankAccount), ds.getRepository(Project), ds.getRepository(ProjectAccount), undefined, plaid ?? undefined);
}

describe('InvestmentsService.holdingsForProject', () => {
  it('prices connected accounts live, one Plaid call per item, and shows a manual account at cost', async () => {
    const h = await service().holdingsForProject('u1', project.id);
    expect(calls).toEqual([{ itemId: 'item-1', refresh: false }]);
    const [s, i, f] = h.accounts;
    expect(s.status).toBe('live');
    expect(s.account).toMatchObject({ id: schwab.id, plaidItemId: 'item-1' });
    expect(s.asOf).toBe('2026-12-08T15:00:00.000Z');
    expect(s.lastSync).toBe('2026-12-08T14:00:00.000Z');
    expect(s.positions.map((p) => [p.symbol, p.value, p.costBasis, p.costSource, p.unrealized])).toEqual([['SOXL', 2840, 3100, 'broker', -260], ['VTI', 3102.5, 2401.2, 'cofre', 701.3]]);
    expect(s.totals).toMatchObject({ value: 6442.5, cash: 500, unrealized: 441.3 });
    expect(i).toMatchObject({ status: 'live', cash: 1000, positions: [] });
    expect(f).toMatchObject({ status: 'at_cost', reason: 'manual', asOf: null, lastSync: null });
    expect(f.positions[0]).toMatchObject({ symbol: 'MNQ', costBasis: 200, price: null });
    expect(h.asOf).toBe('2026-12-08T15:00:00.000Z');
    /* One account at cost makes the combined view at cost, but every row keeps its own figures and account. */
    expect(h.combined.status).toBe('at_cost');
    expect(h.combined.positions.map((p) => [p.account, p.symbol])).toEqual([['Charles Schwab · Individual', 'VTI'], ['Charles Schwab · Individual', 'SOXL'], ['Apex Trader Funding', 'MNQ']]);
  });

  it('passes refresh through to Plaid', async () => {
    await service().holdingsForProject('u1', project.id, true);
    expect(calls).toEqual([{ itemId: 'item-1', refresh: true }]);
  });

  it('reports the reason when the feed is not available and falls back to cost', async () => {
    fetchAnswer = { reason: 'not_consented' };
    const h = await service().holdingsForProject('u1', project.id);
    expect(h.accounts[0]).toMatchObject({ status: 'at_cost', reason: 'not_consented' });
    expect(h.accounts[0].positions[0]).toMatchObject({ symbol: 'VTI', costBasis: 2401.2, price: null });
  });

  it('is at cost with reason disabled when no Plaid service is wired (tests, local without Plaid)', async () => {
    const h = await service(null).holdings('u1', schwab.id);
    expect(h).toMatchObject({ status: 'at_cost', reason: 'disabled' });
  });
});
