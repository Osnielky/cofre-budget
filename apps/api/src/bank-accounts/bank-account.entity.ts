import {
  Entity, PrimaryGeneratedColumn, Column,
  ManyToOne, JoinColumn,
  CreateDateColumn, UpdateDateColumn, Index,
} from 'typeorm';
import { User } from '../users/user.entity';

// Stored as a free-form string column; this union documents the supported values.
// See account-types.ts for liability / tracking / importable classification.
export type AccountType =
  | 'checking' | 'savings' | 'credit' | 'cash' | 'line_of_credit' | 'paypal' | 'merchant' // budget
  | 'investment' | 'mortgage' | 'other_asset' | 'other_liability'; // tracking

@Entity('bank_accounts')
@Index(['userId'])
@Index(['plaidAccountId'])
export class BankAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  userId: string;

  @Column()
  bankName: string;

  @Column()
  accountName: string;

  @Column({ default: 'checking' })
  accountType: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  balance: number;

  @Column({ default: 'USD' })
  currency: string;

  @Column({ nullable: true })
  color: string;

  /* 'manual' | 'plaid' */
  @Column({ default: 'manual' })
  provider: string;

  /* Our PlaidItem.id — null for manual accounts */
  @Column({ nullable: true })
  plaidItemId: string;

  /* Plaid's account_id within the Item */
  @Column({ nullable: true })
  plaidAccountId: string;

  /* Last 4 digits of account/card number — used to validate CSV imports */
  @Column({ nullable: true, length: 4 })
  last4: string;

  /* Closure (see closure.ts). closedOn: the day the owner says the account closed, null = open.
     closedSource: 'manual' or 'bank' (confirmed after the bank stopped listing it).
     missingFromBankSince: first sync day the bank's list lacked this Plaid account; null when
     listed or manual. missingDismissedAt: set by "Still open" — while set the account is not
     stamped again; both clear when the bank lists the account again. */
  @Column({ type: 'date', nullable: true })
  closedOn: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true })
  closedSource: string | null;

  @Column({ type: 'date', nullable: true })
  missingFromBankSince: string | null;

  @Column({ type: 'timestamp', nullable: true })
  missingDismissedAt: Date | null;

  /* Set when this account is auto-managed by an Asset (value or loan account).
     Such accounts are hidden from the manual Accounts list. */
  @Column({ type: 'uuid', nullable: true })
  managedByAssetId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
