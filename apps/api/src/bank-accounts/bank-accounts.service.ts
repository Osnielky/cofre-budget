import { Injectable, NotFoundException, ForbiddenException, Optional, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BankAccount } from './bank-account.entity';
import { Transaction } from '../transactions/transaction.entity';
import { PlaidItem } from '../plaid/plaid-item.entity';
import { PlaidService } from '../plaid/plaid.service';
import { CreateBankAccountDto, BANK_ACCOUNT_FIELDS } from './dto/create-bank-account.dto';
import { pickFields } from '../common/http/pick-fields';
import { BalanceHistoryService, todayKey } from './balance-history.service';
import { CLOSED_SOURCES, isClosed, validateClosedOn, type ClosedSource } from './closure';

/** Everyone has some cash. New users get this account on their first visit; the
 *  balance stays $0 until they type what they have on hand. */
export const DEFAULT_CASH_ACCOUNT = {
  bankName: 'Cash', accountName: 'My Cash', accountType: 'cash', balance: 0, currency: 'USD', color: '#4FBF7F', provider: 'manual',
} as const;

@Injectable()
export class BankAccountsService {
  constructor(
    @InjectRepository(BankAccount)
    private repo: Repository<BankAccount>,
    @InjectRepository(Transaction)
    private txRepo: Repository<Transaction>,
    @InjectRepository(PlaidItem)
    private plaidItemRepo: Repository<PlaidItem>,
    private plaidService: PlaidService,
    @Optional() private balances?: BalanceHistoryService,
  ) {}

  /** Number of transactions booked to this account (ownership-checked). */
  async countTransactions(id: string, userId: string): Promise<number> {
    const account = await this.repo.findOneBy({ id });
    if (!account) throw new NotFoundException();
    if (account.userId !== userId) throw new ForbiddenException();
    return this.txRepo.count({ where: { bankAccountId: id } });
  }

  /** The user's accounts. Closed ones (closure.ts) are left out unless `includeClosed` — the
   *  safe default: the web computes net worth and fills several pickers from this list, and a
   *  consumer nobody remembered must not count a closed card. */
  async findAllByUser(userId: string, opts: { includeClosed?: boolean } = {}): Promise<(BankAccount & { txCount: number; plaidStatus: string | null; investmentsStatus: string | null; plaidNewAccounts: boolean })[]> {
    let accounts = await this.repo.find({ where: { userId }, order: { createdAt: 'ASC' } });
    // First visit, no accounts at all: start them off with a cash account. Only
    // when the list is empty, so a deleted cash account stays deleted as long as
    // the user keeps any other account.
    if (accounts.length === 0) {
      await this.repo.save(this.repo.create({ ...DEFAULT_CASH_ACCOUNT, userId }));
      accounts = await this.repo.find({ where: { userId }, order: { createdAt: 'ASC' } });
    }
    if (!opts.includeClosed) accounts = accounts.filter((a) => !isClosed(a));
    const counts = await this.txRepo
      .createQueryBuilder('t')
      .select('t.bankAccountId', 'id')
      .addSelect('COUNT(*)', 'c')
      .where('t.userId = :userId', { userId })
      .andWhere('t.bankAccountId IS NOT NULL')
      .groupBy('t.bankAccountId')
      .getRawMany<{ id: string; c: string }>();
    const byId = new Map(counts.map((r) => [r.id, Number(r.c)]));

    const plaidItems = await this.plaidItemRepo.find({ where: { userId } });
    const statusByPlaidItemId = new Map(plaidItems.map((p) => [p.id, p.status]));
    const investmentsByPlaidItemId = new Map(plaidItems.map((p) => [p.id, p.investmentsStatus ?? null]));
    const newAccountsByPlaidItemId = new Map(plaidItems.map((p) => [p.id, !!p.newAccountsAvailable]));

    return accounts.map((a) => ({
      ...a,
      txCount: byId.get(a.id) ?? 0,
      plaidStatus: a.plaidItemId ? statusByPlaidItemId.get(a.plaidItemId) ?? null : null,
      /* Only meaningful on investment accounts; null until the first Investments attempt. */
      investmentsStatus: a.plaidItemId && a.accountType === 'investment' ? investmentsByPlaidItemId.get(a.plaidItemId) ?? null : null,
      /* Plaid reported an account at this bank that the connection does not carry yet. */
      plaidNewAccounts: a.plaidItemId ? newAccountsByPlaidItemId.get(a.plaidItemId) ?? false : false,
    }));
  }

  private async owned(id: string, userId: string): Promise<BankAccount> {
    const account = await this.repo.findOneBy({ id, userId });
    if (!account) throw new NotFoundException();
    return account;
  }

  /** Close (a date, default source 'manual'; 'bank' only once the bank stopped listing it)
   *  or reopen (`closedOn: null`). Closing clears the missing-from-bank stamp. */
  async setClosure(id: string, userId: string, body: unknown): Promise<BankAccount> {
    const account = await this.owned(id, userId);
    const b = (body ?? {}) as { closedOn?: unknown; source?: unknown };
    if (b.closedOn === null) {
      account.closedOn = null;
      account.closedSource = null;
      account.missingFromBankSince = null;
      return this.repo.save(account);
    }
    const closedOn = validateClosedOn(b.closedOn, todayKey());
    const source = (b.source ?? 'manual') as ClosedSource;
    if (!CLOSED_SOURCES.includes(source)) throw new BadRequestException('Unknown close source.');
    if (source === 'bank' && !account.missingFromBankSince) {
      throw new BadRequestException('The bank has not stopped listing this account.');
    }
    account.closedOn = closedOn;
    account.closedSource = source;
    account.missingFromBankSince = null;
    return this.repo.save(account);
  }

  /** "Still open": the owner says the vanished account is not closed. Silences the prompt
   *  until the bank lists the account again (which clears both fields). */
  async markStillOpen(id: string, userId: string): Promise<BankAccount> {
    const account = await this.owned(id, userId);
    account.missingFromBankSince = null;
    account.missingDismissedAt = new Date();
    return this.repo.save(account);
  }

  countByUser(userId: string): Promise<number> {
    return this.repo.count({ where: { userId } });
  }

  async create(userId: string, dto: CreateBankAccountDto): Promise<BankAccount> {
    const account = await this.repo.save(this.repo.create({ ...pickFields(dto, BANK_ACCOUNT_FIELDS), userId }));
    await this.balances?.record([account]);
    return account;
  }

  async update(id: string, userId: string, dto: Partial<CreateBankAccountDto>): Promise<BankAccount> {
    const account = await this.repo.findOneBy({ id });
    if (!account) throw new NotFoundException();
    if (account.userId !== userId) throw new ForbiddenException();
    Object.assign(account, pickFields(dto, BANK_ACCOUNT_FIELDS));
    const saved = await this.repo.save(account);
    if (dto.balance !== undefined) await this.balances?.record([saved]);
    return saved;
  }

  async remove(id: string, userId: string, deleteTransactions = false): Promise<void> {
    const account = await this.repo.findOneBy({ id });
    if (!account) throw new NotFoundException();
    if (account.userId !== userId) throw new ForbiddenException();
    // Otherwise the relation's onDelete: 'SET NULL' orphans them ("Unknown Bank").
    if (deleteTransactions) {
      await this.txRepo.delete({ bankAccountId: id });
    }
    const { plaidItemId } = account;
    await this.repo.remove(account);

    /* An Item can back multiple accounts (e.g. checking + savings) — only tell Plaid
       to remove it once none of them reference it any more. */
    if (plaidItemId) {
      const remaining = await this.repo.count({ where: { plaidItemId } });
      if (remaining === 0) {
        await this.plaidService.removeItem(plaidItemId, userId);
      }
    }
  }
}
