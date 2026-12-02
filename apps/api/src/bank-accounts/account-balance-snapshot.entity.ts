import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, UpdateDateColumn, Index } from 'typeorm';
import { BankAccount } from './bank-account.entity';

/** One account's balance on one day. Written whenever a balance is refreshed
 *  (Plaid sync, manual edit) and whenever the net-worth snapshot is taken; the
 *  last write of the day wins. The investing project's "account value" and
 *  "gain or loss" read this; history starts the day it shipped (2026-12). */
@Entity('account_balance_snapshots')
@Index(['bankAccountId', 'date'], { unique: true })
export class AccountBalanceSnapshot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  userId: string;

  @ManyToOne(() => BankAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankAccountId' })
  bankAccount: BankAccount;

  @Column()
  bankAccountId: string;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'decimal', precision: 14, scale: 2 })
  balance: string;

  @UpdateDateColumn()
  updatedAt: Date;
}
