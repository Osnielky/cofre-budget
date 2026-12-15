import {
  Entity, PrimaryColumn, Column, OneToOne, ManyToOne, JoinColumn, Index, CreateDateColumn, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import type {
  BenefitTerm, CardNetwork, ChoiceCategory, FeeTerm, RateTerm, RewardsTerms,
} from './document-types';

/* What a card's documents (or the owner, by hand) state about it: rates with their
   intro windows, fees, the rewards structure, benefits. One row per credit card,
   written only by a confirmed extraction or a hand edit — never by the model alone.
   `manualFields` keeps a hand-edited field safe from a later extraction. */
@Entity('card_terms')
export class CardTerms {
  @PrimaryColumn('uuid')
  bankAccountId: string;

  @OneToOne(() => BankAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankAccountId' })
  bankAccount: BankAccount;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index()
  @Column()
  userId: string;

  @Column({ type: 'varchar', nullable: true })
  productName: string | null;

  @Column({ type: 'varchar', nullable: true })
  network: CardNetwork | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  creditLine: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  cashCreditLine: number | null;

  @Column({ type: 'simple-json' })
  rates: RateTerm[];

  @Column({ type: 'simple-json' })
  fees: FeeTerm[];

  @Column({ type: 'simple-json', nullable: true })
  rewards: RewardsTerms | null;

  /* Owner-set, never extracted: the document only states the default. */
  @Column({ type: 'simple-json', nullable: true })
  choiceCategory: ChoiceCategory | null;

  @Column({ type: 'simple-json' })
  benefits: BenefitTerm[];

  @Column({ type: 'integer', nullable: true })
  gracePeriodDays: number | null;

  @Column({ type: 'date', nullable: true })
  termsAsOf: string | null;

  @Column({ type: 'simple-array' })
  sourceDocumentIds: string[];

  @Column({ type: 'simple-array' })
  manualFields: string[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
