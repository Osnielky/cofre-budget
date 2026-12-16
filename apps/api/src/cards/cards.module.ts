import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { PlaidItem } from '../plaid/plaid-item.entity';
import { Transaction } from '../transactions/transaction.entity';
import { CreditCardDetail } from './credit-card-detail.entity';
import { CardProfile } from './card-profile.entity';
import { CreditCardsService } from './credit-cards.service';
import { CardsController } from './cards.controller';
import { CardDocument } from './documents/card-document.entity';
import { AccountBalanceSnapshot } from '../bank-accounts/account-balance-snapshot.entity';
import { CardTerms } from './documents/card-terms.entity';
import { CardDocumentsService } from './documents/card-documents.service';
import { CardDocumentsController } from './documents/card-documents.controller';
import { CardExtractionService } from './documents/card-extraction.service';
import { CardTermsService } from './documents/card-terms.service';
import { CardTermsController } from './documents/card-terms.controller';
import { AnthropicExtractionClient, EXTRACTION_CLIENT } from './documents/extraction.client';
import { AiUsageModule } from '../ai-agent/ai-usage.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([CreditCardDetail, CardProfile, BankAccount, PlaidItem, Transaction, CardDocument, CardTerms, AccountBalanceSnapshot]),
    /* Card extraction meters itself against the Ask Cofre allowance. */
    AiUsageModule,
  ],
  providers: [CreditCardsService, CardDocumentsService, CardExtractionService, CardTermsService, { provide: EXTRACTION_CLIENT, useClass: AnthropicExtractionClient }],
  controllers: [CardsController, CardDocumentsController, CardTermsController],
  exports: [CreditCardsService, CardDocumentsService, CardTermsService],
})
export class CardsModule {}
