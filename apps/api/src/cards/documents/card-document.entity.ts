import {
  Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index, CreateDateColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import type { DigestSection, DocumentKind, ExtractedCardDocument, ExtractionStatus } from './document-types';

/* One uploaded card document (welcome kit, agreement, rewards rules, score letter…).
   The bytes live in `card_document_blobs` (raw SQL only); this row carries what the
   extraction learned: the digest the advisor reads, the text layer when the PDF has
   one, and the parsed terms awaiting the owner's confirmation. */
@Entity('card_documents')
@Index(['userId', 'bankAccountId'])
export class CardDocument {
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

  @Column({ type: 'varchar', default: 'other' })
  kind: DocumentKind;

  @Column({ type: 'varchar', length: 255 })
  fileName: string;

  @Column({ type: 'varchar', length: 40 })
  mimeType: string;

  @Column({ type: 'integer' })
  byteSize: number;

  @Column({ type: 'integer', nullable: true })
  pageCount: number | null;

  @CreateDateColumn()
  uploadedAt: Date;

  /* The PDF's own text (pdf-parse), capped; null for scans and images. */
  @Column({ type: 'text', nullable: true })
  textLayer: string | null;

  @Column({ type: 'simple-json', nullable: true })
  digest: DigestSection[] | null;

  /* Parsed extraction awaiting review; cleared on confirm. */
  @Column({ type: 'simple-json', nullable: true })
  extracted: ExtractedCardDocument | null;

  @Column({ type: 'varchar', default: 'none' })
  extractionStatus: ExtractionStatus;

  /* A code (model_error, invalid_json, invalid_shape, timeout) — never model text. */
  @Column({ type: 'varchar', nullable: true })
  extractionError: string | null;

  @Column({ type: Date, nullable: true, default: null })
  extractionStartedAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ type: 'date', nullable: true })
  termsAsOf: string | null;
}
