import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Transaction } from '../transactions/transaction.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { Project } from '../projects/project.entity';
import { ProjectAccount } from '../projects/project-account.entity';
import { InvestmentsService } from './investments.service';
import { InvestmentsController } from './investments.controller';
import { BalanceHistoryModule } from '../bank-accounts/balance-history.module';
import { PlaidModule } from '../plaid/plaid.module';

@Module({
  imports: [TypeOrmModule.forFeature([Transaction, BankAccount, Project, ProjectAccount]), BalanceHistoryModule, PlaidModule],
  controllers: [InvestmentsController],
  providers: [InvestmentsService],
  exports: [InvestmentsService],
})
export class InvestmentsModule {}
