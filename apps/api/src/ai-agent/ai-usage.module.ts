import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiConversation } from './ai-conversation.entity';
import { AiMessage } from './ai-message.entity';
import { AiUsageEvent } from './ai-usage-event.entity';
import { AiUsageService } from './ai-usage.service';

@Module({
  imports: [TypeOrmModule.forFeature([AiConversation, AiMessage, AiUsageEvent])],
  providers: [AiUsageService],
  exports: [AiUsageService],
})
export class AiUsageModule {}
