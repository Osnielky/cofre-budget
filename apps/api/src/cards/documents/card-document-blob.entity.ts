import { Entity, PrimaryColumn, Column } from 'typeorm';

/**
 * The bytes of a card document, keyed by document id. Kept apart from
 * `card_documents` so the file is only read by the download endpoint and the
 * extraction (raw SQL, like `support_screenshots`; sqlite tests create the table
 * by hand because the sqlite driver has no `bytea`). No FK: the service deletes
 * the blob before the row.
 */
@Entity('card_document_blobs')
export class CardDocumentBlob {
  @PrimaryColumn('uuid')
  documentId: string;

  @Column({ type: 'bytea' })
  data: Buffer;

  @Column({ type: 'varchar', length: 40 })
  mimeType: string;
}
