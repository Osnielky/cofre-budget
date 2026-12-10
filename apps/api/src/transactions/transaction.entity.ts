import {
  Entity, PrimaryGeneratedColumn, Column,
  ManyToOne, JoinColumn, Index,
  CreateDateColumn, UpdateDateColumn,
} from 'typeorm';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { Category } from '../categories/category.entity';
import { ProjectCategory } from '../projects/project-category.entity';
import { CategorizationRule } from '../categorization-rules/categorization-rule.entity';

/* externalId (Plaid transaction_id, or a CSV reference/composite key) is only
   guaranteed unique per user — two different users' CSV imports can produce
   the identical composite fallback key (same date/name/amount, e.g. a Schwab
   MoneyLink transfer with no reference-number column), so uniqueness must be
   scoped to the owning user, not global. */
@Entity('transactions')
@Index(['userId', 'externalId'], { unique: true })
/* The list, budgets, net worth and imports all filter by owner + date or
   account + date; the single-column ones back the FKs' SET NULL and the
   project / receipt / recurring lookups. Postgres indexes none of these on its own. */
@Index(['userId', 'date'])
@Index(['bankAccountId', 'date'])
@Index(['categoryId'])
@Index(['projectId'])
@Index(['recurringRuleId'])
@Index(['parentId'])
@Index(['importId'])
export class Transaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @ManyToOne(() => BankAccount, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'bankAccountId' })
  bankAccount: BankAccount;

  @Column({ nullable: true })
  bankAccountId: string;

  /* External dedup key — Plaid transaction_id or CSV reference number.
     Uniqueness is enforced per-user via the composite index above. */
  @Column({ nullable: true })
  externalId: string;

  /* 'plaid' | 'csv' | 'manual' */
  @Column({ default: 'plaid' })
  source: string;

  /* The CSV import run that created this row (csv_imports.id); null for every other
     source. A plain column, not a relation: every sqlite test that lists Transaction
     would otherwise have to list CsvImport too, and nothing joins through it. */
  @Column({ type: 'varchar', nullable: true })
  importId: string | null;

  /* Positive = money in (income/refund), Negative = money out (expense) */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: number;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  merchantName: string | null;

  /* User-assigned category */
  @Column({ nullable: true })
  category: string;

  @ManyToOne(() => Category, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'categoryId' })
  categoryRef: Category;

  @Column({ nullable: true })
  categoryId: string;

  /* Set when this row was materialised from a RecurringRule. Nulled rather than
     cascaded when the rule is deleted, so past spending survives. */
  @Column({ type: 'varchar', nullable: true })
  recurringRuleId: string | null;

  /* Set when this transaction is a repayment of a debt (excluded from income/expense). */
  @Column({ type: 'varchar', nullable: true })
  debtId: string | null;

  /* For transfer-type categories: the counterpart account */
  @ManyToOne(() => BankAccount, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'transferAccountId' })
  transferAccount: BankAccount;

  @Column({ nullable: true })
  transferAccountId: string;

  /* The transaction on the other side of this transfer */
  @Column({ nullable: true })
  counterpartTxId: string;

  /* Project this transaction is linked to */
  @Column({ nullable: true })
  projectId: string;

  /* Project-level category (e.g. "Tires", "Mechanic") */
  @Column({ nullable: true })
  projectCategoryId: string;

  @ManyToOne(() => ProjectCategory, { nullable: true, eager: false })
  @JoinColumn({ name: 'projectCategoryId' })
  projectCategoryRef: ProjectCategory;

  /* Trading projects: which of the project's accounts this money belongs to — an
     evaluation paid from a card, a payout received in checking. Only set on rows
     that have a projectId; cleared when the row is unlinked or the account leaves
     the project. */
  @ManyToOne(() => BankAccount, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'tradingAccountId' })
  tradingAccount: BankAccount;

  @Column({ type: 'uuid', nullable: true })
  tradingAccountId: string | null;

  /* Asset this transaction is linked to (owned-asset income/expense tag) */
  @Column({ type: 'uuid', nullable: true })
  assetId: string | null;

  /* Plaid's category hierarchy, e.g. ["Food and Drink", "Restaurants"]; for a Plaid
     Investments row it is [type, subtype], e.g. ["buy", "buy"] or ["cash", "dividend"]. */
  @Column({ type: 'simple-array', nullable: true })
  plaidCategory: string[];

  /* Brokerage activity (Plaid Investments, later broker CSVs). Null on every other row.
     `quantity` keeps Plaid's sign: positive for buys, negative for sells. The
     performance engine (investments/performance.ts) reads these; the note keeps the
     human line ("Buy · 10 × VTI @ $240.12"). */
  @Column({ type: 'varchar', length: 32, nullable: true })
  symbol: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  securityName: string | null;

  @Column({ type: 'decimal', precision: 18, scale: 6, nullable: true })
  quantity: number | null;

  @Column({ type: 'decimal', precision: 18, scale: 6, nullable: true })
  price: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  fees: number | null;

  @Column({ type: 'date' })
  date: string;

  @Column({ default: false })
  pending: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'uuid', nullable: true, default: null })
  parentId: string | null;

  @Column({ default: false })
  isSplitParent: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true, default: null })
  note: string | null;

  @Column({ type: 'uuid', nullable: true, default: null })
  receiptId: string | null;

  /* Set when this transaction's category was applied automatically by a
     CategorizationRule, rather than picked manually — powers the "ruled"
     indicator and lets it be cleared without affecting the category itself. */
  @ManyToOne(() => CategorizationRule, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'categorizedByRuleId' })
  categorizedByRule: CategorizationRule;

  @Column({ type: 'uuid', nullable: true, default: null })
  categorizedByRuleId: string | null;
}
