import { Entity, PrimaryColumn, Column, OneToOne, JoinColumn } from 'typeorm';
import { CardDocument } from './card-document.entity';

/**
 * The bytes of a card document, keyed by document id. Kept apart from
 * `card_documents` so the file is only read by the download endpoint and the
 * extraction (raw SQL, like `support_screenshots`; sqlite tests create the table
 * by hand because the sqlite driver has no `bytea`). The FK cascades, so every
 * path that removes a document, an account or a user drops the bytes too.
 */
@Entity('card_document_blobs')
export class CardDocumentBlob {
  @PrimaryColumn('uuid')
  documentId: string;

  @OneToOne(() => CardDocument, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'documentId' })
  document: CardDocument;

  @Column({ type: 'bytea' })
  data: Buffer;

  @Column({ type: 'varchar', length: 40 })
  mimeType: string;
}
