import { ForbiddenException, HttpException, HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AiUsageService } from '../../ai-agent/ai-usage.service';
import { EXTRACTION_UNITS, messageUsage, usageWindowStart } from '../../ai-agent/ai-usage';
import { timed } from '../../common/logging/timed';
import { CardDocument } from './card-document.entity';
import { CardDocumentsService, PENDING_TIMEOUT_MS } from './card-documents.service';
import { CardDocumentView } from './document-types';
import { AnthropicExtractionClient, EXTRACTION_CLIENT, ExtractionClient } from './extraction.client';
import { ExtractionParseError, parseExtraction } from './extraction.parse';
import { EXTRACTION_INSTRUCTIONS } from './extraction.prompt';

export const USAGE_KIND = 'card_extraction';
export const MAX_EXTRACTIONS_PER_HOUR = 10;

type Requester = { id: string; plan: string; isDemo?: boolean };

/* Reads a stored card document with Claude in the background. `start` meters the
   call against the Ask Cofre allowance and returns at once; the web polls the
   document until it is done or failed. */
@Injectable()
export class CardExtractionService {
  private readonly logger = new Logger(CardExtractionService.name);
  private readonly client: ExtractionClient;
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    @InjectRepository(CardDocument) private docs: Repository<CardDocument>,
    private ds: DataSource,
    private usage: AiUsageService,
    private documents: CardDocumentsService,
    @Optional() @Inject(EXTRACTION_CLIENT) client?: ExtractionClient,
  ) {
    this.client = client ?? new AnthropicExtractionClient();
  }

  /** 403 AI_MESSAGE_LIMIT when the allowance cannot cover one extraction, 429 when the hourly cap is hit. */
  async assertCanStart(user: Requester): Promise<void> {
    const now = new Date();
    const recent = await this.usage.countEventsSince(user.id, USAGE_KIND, new Date(now.getTime() - 3_600_000));
    if (recent >= MAX_EXTRACTIONS_PER_HOUR) {
      throw new HttpException({
        message: `You've read ${MAX_EXTRACTIONS_PER_HOUR} documents in the last hour. Try again a little later.`,
        code: 'CARD_EXTRACTION_RATE',
      }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const used = await this.usage.countUsageSince(user.id, usageWindowStart(user.plan, now, user.isDemo));
    const usage = messageUsage(user.plan, used, now, user.isDemo);
    if (usage.remaining < EXTRACTION_UNITS) {
      throw new ForbiddenException({
        message: usage.period === 'month'
          ? `Reading a document uses ${EXTRACTION_UNITS} of your Ask Cofre messages and you have ${usage.remaining} left this month. They reset on the 1st (UTC).`
          : `Reading a document uses ${EXTRACTION_UNITS} of your Ask Cofre messages and you have ${usage.remaining} left today. They reset at midnight UTC.`,
        code: 'AI_MESSAGE_LIMIT',
        usage,
      });
    }
  }

  async start(user: Requester, documentId: string): Promise<CardDocumentView> {
    const row = await this.documents.own(user.id, documentId);
    const current = this.documents.toView(row);
    if (current.extractionStatus === 'pending') return current; // already running; never charge twice

    await this.assertCanStart(user);
    /* One conditional UPDATE claims the row: two requests racing here (a double
       click, two tabs) cannot both pass the "not pending" read above and both
       charge. A stale pending row (the worker died) is claimable again. */
    const claim = await this.docs.createQueryBuilder().update(CardDocument)
      .set({ extractionStatus: 'pending', extractionStartedAt: new Date(), extractionError: null, attempts: () => '"attempts" + 1' })
      .where('id = :id', { id: row.id })
      .andWhere('("extractionStatus" != :pending OR "extractionStartedAt" IS NULL OR "extractionStartedAt" < :stale)', {
        pending: 'pending', stale: new Date(Date.now() - PENDING_TIMEOUT_MS),
      })
      .execute();
    if (!claim.affected) return this.documents.toView((await this.docs.findOneBy({ id: row.id })) ?? row);
    /* A read that never happened (the model errored, or the run stalled past the timeout
       on a throttled instance) was still paid for: the retry is on the house. A parse
       failure is the model's answer and counts again. A free retry is still one model call,
       so it records a zero-unit event: the hourly cap counts events, not units, and a
       document that times out every run cannot be retried without limit. */
    const unpaidRead = current.extractionStatus === 'failed' && (current.extractionError === 'model_error' || current.extractionError === 'timeout');
    await this.usage.recordUsage(user.id, USAGE_KIND, unpaidRead ? 0 : EXTRACTION_UNITS);

    const run = this.runExtraction(row.id)
      .catch((err) => this.logger.error({ message: 'card extraction crashed', error: String(err?.message ?? err) }))
      .finally(() => this.inFlight.delete(row.id));
    this.inFlight.set(row.id, run);

    return this.documents.toView((await this.docs.findOneBy({ id: row.id })) ?? row);
  }

  /** Resolves once the background run for this document has written its result (tests, shutdown). */
  async whenSettled(documentId: string): Promise<void> {
    await this.inFlight.get(documentId);
  }

  async runExtraction(documentId: string): Promise<void> {
    const row = await this.docs.findOneBy({ id: documentId });
    if (!row) return;
    try {
      const file = await this.documents.file(row.userId, row.id);
      const result = await timed('anthropic', 'extractCardDocument', () => this.client.extract(file, EXTRACTION_INSTRUCTIONS), { slowMs: 60_000 });
      this.logger.log({
        message: 'card document extracted',
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        cacheReadInputTokens: result.cacheReadInputTokens ?? 0,
        cacheCreationInputTokens: result.cacheCreationInputTokens ?? 0,
      });
      const extracted = parseExtraction(result.text);
      await this.docs.update({ id: row.id, extractionStatus: 'pending' }, {
        kind: extracted.kind,
        termsAsOf: extracted.termsAsOf,
        digest: extracted.digest.length ? extracted.digest : null,
        extracted,
        extractionStatus: 'done',
        extractionError: null,
      });
    } catch (err) {
      const code = err instanceof ExtractionParseError ? err.code : 'model_error';
      this.logger.warn({ message: 'card extraction failed', code });
      await this.docs.update({ id: row.id, extractionStatus: 'pending' }, { extractionStatus: 'failed', extractionError: code });
    }
  }
}
