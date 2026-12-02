import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AccountBalanceSnapshot } from './account-balance-snapshot.entity';

export type SnapshotSource = { id: string; userId: string; balance: number | string };

/** Today in the server's local calendar, YYYY-MM-DD — the same convention as transaction dates. */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Injectable()
export class BalanceHistoryService {
  private readonly logger = new Logger(BalanceHistoryService.name);

  constructor(@InjectRepository(AccountBalanceSnapshot) private repo: Repository<AccountBalanceSnapshot>) {}

  /** Upserts the day's balance for each account. Never throws: a snapshot that fails
   *  must not break the sync or the page that triggered it. */
  async record(accounts: SnapshotSource[], date: string = todayKey()): Promise<void> {
    if (accounts.length === 0) return;
    try {
      await this.repo.upsert(
        accounts.map((a) => ({ userId: a.userId, bankAccountId: a.id, date, balance: Number(a.balance).toFixed(2) })),
        ['bankAccountId', 'date'],
      );
    } catch (err) {
      this.logger.warn(`Could not record balance history: ${(err as Error).message}`);
    }
  }

  /** Every snapshot of the given accounts, oldest first. */
  history(accountIds: string[]): Promise<AccountBalanceSnapshot[]> {
    if (accountIds.length === 0) return Promise.resolve([]);
    return this.repo.find({ where: { bankAccountId: In(accountIds) }, order: { date: 'ASC' } });
  }
}
