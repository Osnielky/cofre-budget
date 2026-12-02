import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountBalanceSnapshot } from './account-balance-snapshot.entity';
import { BalanceHistoryService } from './balance-history.service';

/* Its own module (not BankAccountsModule) so Plaid, Bank Accounts, Net Worth and
   Investments can all import it without a cycle. */
@Module({
  imports: [TypeOrmModule.forFeature([AccountBalanceSnapshot])],
  providers: [BalanceHistoryService],
  exports: [BalanceHistoryService],
})
export class BalanceHistoryModule {}
