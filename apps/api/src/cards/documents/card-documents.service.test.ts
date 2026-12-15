import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { User } from '../../users/user.entity';
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import { CardDocument } from './card-document.entity';
import { CardDocumentsService } from './card-documents.service';
import { tinyPdf } from './fixtures/tiny-pdf';

describe('CardDocumentsService', () => {
  let ds: DataSource;
  let service: CardDocumentsService;
  let u1: string; let u2: string; let card: string; let checking: string; let otherCard: string;

  beforeEach(async () => {
    ds = new DataSource({
      type: 'better-sqlite3', database: ':memory:', dropSchema: true,
      entities: [User, BankAccount, CardDocument], synchronize: true,
    });
    await ds.initialize();
    await ds.query('CREATE TABLE card_document_blobs ("documentId" varchar PRIMARY KEY, data BLOB NOT NULL, "mimeType" varchar NOT NULL)');
    const users = ds.getRepository(User);
    u1 = (await users.save(users.create({ email: 'a@example.com', name: 'A', plan: 'pro' } as any)) as any).id;
    u2 = (await users.save(users.create({ email: 'b@example.com', name: 'B', plan: 'pro' } as any)) as any).id;
    const accounts = ds.getRepository(BankAccount);
    const mk = async (userId: string, accountType: string) =>
      (await accounts.save(accounts.create({ userId, bankName: 'Bank', accountName: 'Acct', accountType, balance: 0, currency: 'USD', color: '#000', provider: 'manual' } as any)) as any).id;
    card = await mk(u1, 'credit'); checking = await mk(u1, 'checking'); otherCard = await mk(u2, 'credit');
    service = new CardDocumentsService(ds.getRepository(CardDocument), accounts, ds);
  });

  const pdf = (pages: string[], name = 'welcome.pdf') => {
    const buffer = tinyPdf(pages);
    return { originalname: name, mimetype: 'application/pdf', size: buffer.length, buffer };
  };

  it('stores a pdf with its page count and lists it newest first', async () => {
    const first = await service.store(u1, card, pdf(['Welcome to your card. '.repeat(20)], 'first.pdf'));
    expect(first).toMatchObject({ bankAccountId: card, kind: 'other', fileName: 'first.pdf', mimeType: 'application/pdf', pageCount: 1, extractionStatus: 'none', extracted: null, hasText: true, hasDigest: false });
    await ds.getRepository(CardDocument).update({ id: first.id }, { uploadedAt: new Date(Date.now() - 3_600_000) });
    const second = await service.store(u1, card, pdf(['Page one text that is long enough to count as a text layer. '.repeat(5), 'Page two'], 'second.pdf'));
    expect(second.pageCount).toBe(2);
    const list = await service.list(u1, card);
    expect(list.map((d) => d.fileName)).toEqual(['second.pdf', 'first.pdf']);
    const [blob] = await ds.query('SELECT "mimeType", length(data) AS n FROM card_document_blobs WHERE "documentId" = ?', [first.id]);
    expect(blob.mimeType).toBe('application/pdf');
    expect(blob.n).toBeGreaterThan(100);
  });

  it('a scan keeps no text layer', async () => {
    const buffer = Buffer.from('\xff\xd8\xff\xe0JFIF fake', 'latin1');
    const doc = await service.store(u1, card, { originalname: 'IMG_0001.jpg', mimetype: 'image/jpeg', size: buffer.length, buffer });
    expect(doc.hasText).toBe(false);
    expect(doc.pageCount).toBeNull();
  });

  it('refuses a file over the limit and an unsupported type with 400', async () => {
    await expect(service.store(u1, card, { originalname: 'x.heic', mimetype: 'image/heic', size: 10, buffer: Buffer.alloc(10) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.store(u1, card, { originalname: 'x.pdf', mimetype: 'application/pdf', size: 21 * 1024 * 1024, buffer: Buffer.alloc(10) })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a PDF over 60 pages naming the limit', async () => {
    const file = pdf(Array.from({ length: 61 }, (_, i) => `p${i}`));
    await expect(service.store(u1, card, file)).rejects.toThrow('61 pages');
  });

  it('refuses a card that is not the caller\'s and a checking account with 404', async () => {
    await expect(service.store(u1, otherCard, pdf(['x']))).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.store(u1, checking, pdf(['x']))).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.list(u2, card)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('opens the bytes for the owner and 404 for anyone else', async () => {
    const doc = await service.store(u1, card, pdf(['hello']));
    const file = await service.file(u1, doc.id);
    expect(file.mimeType).toBe('application/pdf');
    expect(file.fileName).toBe('welcome.pdf');
    expect(file.data.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(service.file(u2, doc.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.get(u2, doc.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.get(u1, doc.id)).id).toBe(doc.id);
  });

  it('delete removes the row and the blob', async () => {
    const doc = await service.store(u1, card, pdf(['bye']));
    await expect(service.remove(u2, doc.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.remove(u1, doc.id)).toEqual({ removed: true });
    expect(await service.list(u1, card)).toEqual([]);
    expect(await ds.query('SELECT count(*) AS n FROM card_document_blobs')).toEqual([{ n: 0 }]);
  });

  it('a pending row older than ten minutes reads as failed', async () => {
    const doc = await service.store(u1, card, pdf(['slow']));
    await ds.getRepository(CardDocument).update({ id: doc.id }, { extractionStatus: 'pending', extractionStartedAt: new Date(Date.now() - 11 * 60_000) });
    expect(await service.get(u1, doc.id)).toMatchObject({ extractionStatus: 'failed', extractionError: 'timeout' });
    await ds.getRepository(CardDocument).update({ id: doc.id }, { extractionStartedAt: new Date(Date.now() - 2 * 60_000) });
    expect((await service.get(u1, doc.id)).extractionStatus).toBe('pending');
  });

  it('summarises documents per account in one query', async () => {
    await service.store(u1, card, pdf(['a'], 'a.pdf'));
    await ds.getRepository(CardDocument).update({ fileName: 'a.pdf' }, { kind: 'agreement', uploadedAt: new Date(Date.now() - 3_600_000) });
    await service.store(u1, card, pdf(['b'], 'b.pdf'));
    const summary = await service.summaryFor([card, checking]);
    expect(summary.get(card)).toMatchObject({ count: 2, latestKind: 'other' });
    expect(summary.get(card)?.latestAt).toBeTruthy();
    expect(summary.get(checking)).toBeUndefined();
  });
});
