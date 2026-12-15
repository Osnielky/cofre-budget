import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { AiConversation } from './ai-conversation.entity';
import { AiMessage } from './ai-message.entity';
import { AiUsageEvent } from './ai-usage-event.entity';

/* What counts against the Ask Cofre allowance: user chat messages plus the units
   of non-chat spend recorded as usage events (card-document extractions). Its own
   module so features outside the agent (cards) can meter themselves without
   importing AiAgentModule — that import was a module cycle. */
@Injectable()
export class AiUsageService {
  constructor(
    @InjectRepository(AiMessage) private messages: Repository<AiMessage>,
    @InjectRepository(AiUsageEvent) private usageEvents: Repository<AiUsageEvent>,
  ) {}

  /** User messages sent since `since` — the plan's window start from
   *  usageWindowStart() (UTC midnight for Pro, the 1st of the month for Elite).
   *  Deliberately counts soft-deleted conversations too (no deletedAt filter). */
  async countUserMessagesSince(userId: string, since: Date): Promise<number> {
    return this.messages.createQueryBuilder('m')
      .innerJoin(AiConversation, 'c', 'c.id = m."conversationId"')
      .where('c."userId" = :userId', { userId })
      .andWhere("m.role = 'user'")
      .andWhere('m."createdAt" >= :since', { since })
      .getCount();
  }

  /** Everything that counts against the allowance in the window. Both usage counters
   *  (the chat controller and the usage endpoint) and the extraction gate read this one. */
  async countUsageSince(userId: string, since: Date): Promise<number> {
    const [messages, units] = await Promise.all([this.countUserMessagesSince(userId, since), this.unitsSince(userId, null, since)]);
    return messages + units;
  }

  /** Units of one kind (or every kind when null) recorded since `since`. */
  async unitsSince(userId: string, kind: string | null, since: Date): Promise<number> {
    const rows = await this.usageEvents.find({ where: { userId, createdAt: MoreThanOrEqual(since), ...(kind ? { kind } : {}) }, select: ['units'] });
    return rows.reduce((sum, r) => sum + r.units, 0);
  }

  /** How many events of one kind were recorded since `since` (the hourly extraction cap). */
  async countEventsSince(userId: string, kind: string, since: Date): Promise<number> {
    return this.usageEvents.count({ where: { userId, kind, createdAt: MoreThanOrEqual(since) } });
  }

  async recordUsage(userId: string, kind: string, units: number): Promise<void> {
    await this.usageEvents.save(this.usageEvents.create({ userId, kind, units }));
  }
}
