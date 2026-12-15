import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { User } from '../users/user.entity';
import { AiUsageEvent } from './ai-usage-event.entity';
import { AiUsageService } from './ai-usage.service';
import { EXTRACTION_UNITS } from './ai-usage';

/* ai_conversations has a timestamptz column sqlite cannot build, so the message
   count is stubbed and only the usage-event side runs against a real table. */
describe('Ask Cofre usage events', () => {
  let ds: DataSource;
  let service: AiUsageService;
  let userId: string;

  beforeEach(async () => {
    ds = new DataSource({
      type: 'better-sqlite3', database: ':memory:', dropSchema: true,
      entities: [User, AiUsageEvent], synchronize: true,
    });
    await ds.initialize();
    const user = await ds.getRepository(User).save(ds.getRepository(User).create({ email: 'u@example.com', name: 'U', plan: 'pro' } as any));
    userId = (user as any).id;
    service = new AiUsageService({} as any, ds.getRepository(AiUsageEvent));
    (service as any).countUserMessagesSince = async () => 2;
  });

  it('counts user messages plus usage events in the window', async () => {
    const since = new Date(Date.now() - 60_000);
    await service.recordUsage(userId, 'card_extraction', EXTRACTION_UNITS);
    expect(EXTRACTION_UNITS).toBe(3);
    expect(await service.countUsageSince(userId, since)).toBe(5);
  });

  it('ignores events before the window and other users', async () => {
    await service.recordUsage(userId, 'card_extraction', 3);
    await ds.getRepository(AiUsageEvent).update({ userId }, { createdAt: new Date(Date.now() - 48 * 3_600_000) });
    const other = await ds.getRepository(User).save(ds.getRepository(User).create({ email: 'o@example.com', name: 'O', plan: 'pro' } as any));
    await service.recordUsage((other as any).id, 'card_extraction', 3);
    expect(await service.countUsageSince(userId, new Date(Date.now() - 60_000))).toBe(2);
    expect(await service.unitsSince(userId, 'card_extraction', new Date(Date.now() - 60_000))).toBe(0);
  });

  it('counts the events of one kind in the window', async () => {
    await service.recordUsage(userId, 'card_extraction', 3);
    await service.recordUsage(userId, 'card_extraction', 3);
    await service.recordUsage(userId, 'other', 1);
    expect(await service.countEventsSince(userId, 'card_extraction', new Date(Date.now() - 60_000))).toBe(2);
  });
});
