import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ForbiddenException, HttpException } from '@nestjs/common';
import { User } from '../../users/user.entity';
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import { AiUsageEvent } from '../../ai-agent/ai-usage-event.entity';
import { AiUsageService } from '../../ai-agent/ai-usage.service';
import { EXTRACTION_UNITS } from '../../ai-agent/ai-usage';
import { CardDocument } from './card-document.entity';
import { CardDocumentsService } from './card-documents.service';
import { CardExtractionService, ExtractionClient, MAX_EXTRACTIONS_PER_HOUR } from './card-extraction.service';
import { tinyPdf } from './fixtures/tiny-pdf';

const FIXTURE = readFileSync(join(__dirname, 'fixtures', 'welcome-kit.extracted.json'), 'utf8');

class FakeClient implements ExtractionClient {
  calls: { mimeType: string; bytes: number; instructions: string }[] = [];
  answer: () => Promise<string> = async () => `Here is the JSON:\n${FIXTURE}`;
  async extract(file: { data: Buffer; mimeType: string }, instructions: string) {
    this.calls.push({ mimeType: file.mimeType, bytes: file.data.length, instructions });
    return { text: await this.answer(), inputTokens: 1200, outputTokens: 300 };
  }
}

/* The background run reads the blob before it calls the client, so a test that
   holds the client's answer waits until the call has actually been made. */
async function untilReleased(get: () => unknown): Promise<void> {
  for (let i = 0; i < 200 && !get(); i++) await new Promise((r) => setTimeout(r, 5));
}

describe('CardExtractionService', () => {
  let ds: DataSource;
  let conversations: AiUsageService;
  let documents: CardDocumentsService;
  let client: FakeClient;
  let service: CardExtractionService;
  let messagesUsed = 0;
  const user = { id: '', plan: 'pro' };
  let docId: string;

  beforeEach(async () => {
    ds = new DataSource({
      type: 'better-sqlite3', database: ':memory:', dropSchema: true,
      entities: [User, BankAccount, CardDocument, AiUsageEvent], synchronize: true,
    });
    await ds.initialize();
    await ds.query('CREATE TABLE card_document_blobs ("documentId" varchar PRIMARY KEY, data BLOB NOT NULL, "mimeType" varchar NOT NULL)');
    const users = ds.getRepository(User);
    user.id = (await users.save(users.create({ email: 'a@example.com', name: 'A', plan: 'pro' } as any)) as any).id;
    const accounts = ds.getRepository(BankAccount);
    const card = (await accounts.save(accounts.create({ userId: user.id, bankName: 'Bank', accountName: 'Card', accountType: 'credit', balance: 0, currency: 'USD', color: '#000', provider: 'manual' } as any)) as any).id;
    messagesUsed = 0;
    conversations = new AiUsageService({} as any, ds.getRepository(AiUsageEvent));
    (conversations as any).countUserMessagesSince = async () => messagesUsed;
    documents = new CardDocumentsService(ds.getRepository(CardDocument), accounts, ds);
    client = new FakeClient();
    service = new CardExtractionService(ds.getRepository(CardDocument), ds, conversations, documents, client);
    const buffer = tinyPdf(['Welcome to your new card. '.repeat(10)]);
    docId = (await documents.store(user.id, card, { originalname: 'kit.pdf', mimetype: 'application/pdf', size: buffer.length, buffer })).id;
  });

  it('start records 3 units, marks pending and finishes done with the parsed terms', async () => {
    const pending = await service.start(user, docId);
    expect(pending.extractionStatus).toBe('pending');
    expect(pending.extracted).toBeNull();
    expect(await conversations.unitsSince(user.id, 'card_extraction', new Date(Date.now() - 60_000))).toBe(EXTRACTION_UNITS);
    await service.whenSettled(docId);
    const done = await documents.get(user.id, docId);
    expect(done.extractionStatus).toBe('done');
    expect(done.kind).toBe('welcome_kit');
    expect(done.termsAsOf).toBe('2026-11-26');
    expect(done.hasDigest).toBe(true);
    expect(done.extracted?.terms.productName).toBe('Customized Cash Rewards');
    expect(done.extracted?.terms.rates[0]).toMatchObject({ kind: 'purchase', apr: 24.74, intro: { apr: 0, endsOn: '2028-03-31' } });
    expect(done.extracted?.creditScore).toEqual({ score: 712, source: 'experian', asOf: '2026-11-26' });
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].mimeType).toBe('application/pdf');
    expect(client.calls[0].instructions).toContain('welcome_kit');
    const row = await ds.getRepository(CardDocument).findOneByOrFail({ id: docId });
    expect(row.attempts).toBe(1);
    expect(row.digest?.length).toBeGreaterThan(0);
  });

  it('start refuses when the allowance has fewer than 3 units left (403 AI_MESSAGE_LIMIT)', async () => {
    messagesUsed = 23; // Pro: 25 a day, 2 left
    const err = await service.start(user, docId).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.getResponse()).toMatchObject({ code: 'AI_MESSAGE_LIMIT' });
    expect(client.calls).toHaveLength(0);
    expect((await documents.get(user.id, docId)).extractionStatus).toBe('none');
  });

  it('start refuses the eleventh extraction in an hour (429 CARD_EXTRACTION_RATE)', async () => {
    expect(MAX_EXTRACTIONS_PER_HOUR).toBe(10);
    for (let i = 0; i < 10; i++) await conversations.recordUsage(user.id, 'card_extraction', EXTRACTION_UNITS);
    const err = await service.start({ id: user.id, plan: 'elite' }, docId).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.getResponse()).toMatchObject({ code: 'CARD_EXTRACTION_RATE' });
    expect(client.calls).toHaveLength(0);
  });

  it('a client error marks the document failed with model_error', async () => {
    client.answer = async () => { throw new Error('overloaded'); };
    await service.start(user, docId);
    await service.whenSettled(docId);
    expect(await documents.get(user.id, docId)).toMatchObject({ extractionStatus: 'failed', extractionError: 'model_error', extracted: null });
  });

  it('prose without JSON marks it failed with invalid_json', async () => {
    client.answer = async () => 'I could not read this document.';
    await service.start(user, docId);
    await service.whenSettled(docId);
    expect(await documents.get(user.id, docId)).toMatchObject({ extractionStatus: 'failed', extractionError: 'invalid_json' });
  });

  it('a retry on a failed document counts again', async () => {
    client.answer = async () => 'nope';
    await service.start(user, docId);
    await service.whenSettled(docId);
    client.answer = async () => FIXTURE;
    await service.start(user, docId);
    await service.whenSettled(docId);
    expect((await documents.get(user.id, docId)).extractionStatus).toBe('done');
    expect(await conversations.unitsSince(user.id, 'card_extraction', new Date(Date.now() - 60_000))).toBe(2 * EXTRACTION_UNITS);
    expect((await ds.getRepository(CardDocument).findOneByOrFail({ id: docId })).attempts).toBe(2);
  });

  it('a free retry still counts toward the hourly cap — one event per model call, zero units', async () => {
    client.answer = async () => { throw new Error('overloaded'); };
    await service.start(user, docId);
    await service.whenSettled(docId);
    client.answer = async () => FIXTURE;
    await service.start(user, docId);
    await service.whenSettled(docId);
    const since = new Date(Date.now() - 60_000);
    expect(await conversations.countEventsSince(user.id, 'card_extraction', since)).toBe(2);
    expect(await conversations.unitsSince(user.id, 'card_extraction', since)).toBe(EXTRACTION_UNITS);
  });

  it('a retry after a model error is not charged again — the owner paid for a read that never happened', async () => {
    client.answer = async () => { throw new Error('overloaded'); };
    await service.start(user, docId);
    await service.whenSettled(docId);
    client.answer = async () => FIXTURE;
    await service.start(user, docId);
    await service.whenSettled(docId);
    expect((await documents.get(user.id, docId)).extractionStatus).toBe('done');
    expect(await conversations.unitsSince(user.id, 'card_extraction', new Date(Date.now() - 60_000))).toBe(EXTRACTION_UNITS);
    expect((await ds.getRepository(CardDocument).findOneByOrFail({ id: docId })).attempts).toBe(2);
  });

  it('a second start while one is pending returns the pending view without charging again', async () => {
    let release!: () => void;
    client.answer = () => new Promise<string>((r) => { release = () => r(FIXTURE); });
    await service.start(user, docId);
    const again = await service.start(user, docId);
    expect(again.extractionStatus).toBe('pending');
    expect(await conversations.unitsSince(user.id, 'card_extraction', new Date(Date.now() - 60_000))).toBe(EXTRACTION_UNITS);
    await untilReleased(() => release);
    release();
    await service.whenSettled(docId);
    expect((await documents.get(user.id, docId)).extractionStatus).toBe('done');
  });

  it('two simultaneous starts claim the document once and charge once', async () => {
    let release!: () => void;
    client.answer = () => new Promise<string>((r) => { release = () => r(FIXTURE); });
    const [a, b] = await Promise.all([service.start(user, docId), service.start(user, docId)]);
    expect(a.extractionStatus).toBe('pending');
    expect(b.extractionStatus).toBe('pending');
    expect(await conversations.unitsSince(user.id, 'card_extraction', new Date(Date.now() - 60_000))).toBe(EXTRACTION_UNITS);
    await untilReleased(() => release);
    release();
    await service.whenSettled(docId);
    expect(client.calls).toHaveLength(1);
    expect((await ds.getRepository(CardDocument).findOneByOrFail({ id: docId })).attempts).toBe(1);
  });
});
