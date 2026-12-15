import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import pdfParse = require('pdf-parse');
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import { CardDocument } from './card-document.entity';
import { CardDocumentsSummary, CardDocumentView } from './document-types';
import { checkUpload, MAX_PDF_PAGES, pageLimitMessage } from './file-checks';

export type UploadedFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };

/* A pending extraction older than this reads as failed (the worker died or the model hung). */
export const PENDING_TIMEOUT_MS = 10 * 60_000;
/* Text layer kept for the extractor: enough for a 60-page kit, never unbounded. */
const MAX_TEXT_CHARS = 200_000;
/* A crafted PDF must not hold the request forever; parsing past this is refused. */
const PDF_PARSE_TIMEOUT_MS = 20_000;
const MIN_TEXT_CHARS = 200;

@Injectable()
export class CardDocumentsService {
  private readonly logger = new Logger(CardDocumentsService.name);

  constructor(
    @InjectRepository(CardDocument) private documents: Repository<CardDocument>,
    @InjectRepository(BankAccount) private accounts: Repository<BankAccount>,
    private ds: DataSource,
  ) {}

  /** The caller's own credit account, else 404 (never reveals whether the id exists). */
  async ownCard(userId: string, accountId: string): Promise<BankAccount> {
    const account = await this.accounts.findOne({ where: { id: accountId, userId } });
    if (!account || account.accountType !== 'credit') throw new NotFoundException('Card not found');
    return account;
  }

  async store(userId: string, accountId: string, file: UploadedFile): Promise<CardDocumentView> {
    const check = checkUpload(file);
    if (check.ok === false) throw new BadRequestException(check.message);
    await this.ownCard(userId, accountId);

    let pageCount: number | null = null;
    let textLayer: string | null = null;
    if (check.kind === 'pdf') {
      const parsed = await this.readPdf(file.buffer);
      pageCount = parsed.pageCount;
      textLayer = parsed.text;
      if (pageCount > MAX_PDF_PAGES) throw new BadRequestException(pageLimitMessage(pageCount));
    }

    const saved = await this.ds.transaction(async (em) => {
      const row = await em.getRepository(CardDocument).save(
        em.getRepository(CardDocument).create({
          userId,
          bankAccountId: accountId,
          kind: 'other',
          fileName: safeFileName(file.originalname),
          mimeType: file.mimetype.toLowerCase(),
          byteSize: file.size,
          pageCount,
          textLayer,
          extractionStatus: 'none',
        }),
      );
      await em.createQueryBuilder().insert().into('card_document_blobs')
        .values({ documentId: row.id, data: file.buffer, mimeType: row.mimeType }).execute();
      return row;
    });
    this.logger.log({ message: 'card document stored', kind: check.kind, pageCount, bytes: file.size });
    return this.toView(saved);
  }

  private async readPdf(buffer: Buffer): Promise<{ pageCount: number; text: string | null }> {
    try {
      /* A fresh Uint8Array, never the Buffer itself: pdf.js reads the underlying ArrayBuffer
       * from offset 0, and a Node Buffer is often a slice of a shared pool (multer's small
       * uploads, Buffer.from of a short string), which made every xref offset wrong. */
      const parsed = await withTimeout(
        pdfParse(new Uint8Array(buffer) as unknown as Buffer, { max: MAX_PDF_PAGES + 1 }),
        PDF_PARSE_TIMEOUT_MS,
      );
      const text = (parsed.text || '').replace(/\u0000/g, '').trim();
      return {
        pageCount: parsed.numpages,
        text: text.length < MIN_TEXT_CHARS ? null : text.slice(0, MAX_TEXT_CHARS),
      };
    } catch {
      throw new BadRequestException('This file could not be read as a PDF.');
    }
  }

  async list(userId: string, accountId: string): Promise<CardDocumentView[]> {
    await this.ownCard(userId, accountId);
    const rows = await this.documents.find({ where: { userId, bankAccountId: accountId }, order: { uploadedAt: 'DESC', id: 'DESC' } });
    return rows.map((r) => this.toView(r));
  }

  async own(userId: string, id: string): Promise<CardDocument> {
    const row = await this.documents.findOne({ where: { id, userId } });
    if (!row) throw new NotFoundException('Document not found');
    return row;
  }

  async get(userId: string, id: string): Promise<CardDocumentView> {
    return this.toView(await this.own(userId, id));
  }

  async file(userId: string, id: string): Promise<{ data: Buffer; mimeType: string; fileName: string }> {
    const row = await this.own(userId, id);
    const blob = await this.ds.createQueryBuilder().select(['s.data AS data', 's."mimeType" AS "mimeType"'])
      .from('card_document_blobs', 's').where('s."documentId" = :id', { id }).getRawOne<{ data: Buffer; mimeType: string }>();
    if (!blob) throw new NotFoundException('Document not found');
    return { data: Buffer.from(blob.data), mimeType: blob.mimeType, fileName: row.fileName };
  }

  async remove(userId: string, id: string): Promise<{ removed: true }> {
    await this.own(userId, id);
    await this.ds.transaction(async (em) => {
      /* sqlite in tests has no FK cascade on the hand-made blob table; Postgres cascades anyway. */
      await em.createQueryBuilder().delete().from('card_document_blobs').where('"documentId" = :id', { id }).execute();
      await em.getRepository(CardDocument).delete({ id, userId });
    });
    return { removed: true };
  }

  /** One row per account that has documents: count + newest kind / date. */
  async summaryFor(accountIds: string[]): Promise<Map<string, CardDocumentsSummary>> {
    const out = new Map<string, CardDocumentsSummary>();
    if (accountIds.length === 0) return out;
    const rows = await this.documents.find({
      where: { bankAccountId: In(accountIds) },
      select: ['bankAccountId', 'kind', 'uploadedAt'],
      order: { uploadedAt: 'DESC' },
    });
    for (const r of rows) {
      const cur = out.get(r.bankAccountId);
      if (cur) cur.count += 1;
      else out.set(r.bankAccountId, { count: 1, latestKind: r.kind, latestAt: toIso(r.uploadedAt) });
    }
    return out;
  }

  toView(row: CardDocument): CardDocumentView {
    let status = row.extractionStatus;
    let error = row.extractionError;
    if (status === 'pending' && row.extractionStartedAt && Date.now() - new Date(row.extractionStartedAt).getTime() > PENDING_TIMEOUT_MS) {
      status = 'failed';
      error = 'timeout';
    }
    return {
      id: row.id,
      bankAccountId: row.bankAccountId,
      kind: row.kind,
      fileName: row.fileName,
      mimeType: row.mimeType,
      byteSize: row.byteSize,
      pageCount: row.pageCount,
      uploadedAt: toIso(row.uploadedAt),
      termsAsOf: row.termsAsOf,
      extractionStatus: status,
      extractionError: error,
      extracted: status === 'done' ? row.extracted : null,
      hasDigest: !!row.digest,
      hasText: !!row.textLayer,
    };
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('pdf parse timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function toIso(d: Date | string): string {
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

/** Keep the name the user saw, minus path pieces and control characters; capped for the column. */
export function safeFileName(name: string): string {
  const base = (name || 'document').split(/[\\/]/).pop() || 'document';
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  return (clean || 'document').slice(0, 200);
}
