import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';
import { User } from '../users/user.entity';
import { BankAccount } from '../bank-accounts/bank-account.entity';

/* One CSV import run into one account: which file, which dates, how many rows.
   The rows it created carry `transactions.importId`, so the ledger can show just
   that batch and "Undo this import" can remove it again. The modal posts an
   import in chunks; every chunk after the first names the record and adds to it. */
@Entity('csv_imports')
@Index(['userId'])
@Index(['bankAccountId'])
export class CsvImport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  userId: string;

  @ManyToOne(() => BankAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankAccountId' })
  bankAccount: BankAccount;

  @Column()
  bankAccountId: string;

  @Column({ type: 'varchar', nullable: true })
  fileName: string | null;

  /* Oldest and newest row dates the import created (null when it created none). */
  @Column({ type: 'date', nullable: true })
  fromDate: string | null;

  @Column({ type: 'date', nullable: true })
  toDate: string | null;

  @Column({ type: 'int', default: 0 })
  imported: number;

  @Column({ type: 'int', default: 0 })
  skipped: number;

  @CreateDateColumn()
  createdAt: Date;
}
