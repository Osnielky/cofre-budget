import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PlanGuard } from '../../auth/guards/plan.guard';
import { RequiresPlan } from '../../auth/decorators/require-plan.decorator';
import { BlockedInDemo } from '../../common/demo/blocked-in-demo.decorator';
import { CardTermsService } from './card-terms.service';

/* A card's terms (Pro+, like the documents that feed them). */
@UseGuards(JwtAuthGuard, PlanGuard)
@RequiresPlan('pro', 'elite')
@Controller('cards/:accountId/terms')
export class CardTermsController {
  constructor(private service: CardTermsService) {}

  @Get()
  get(@Param('accountId', ParseUUIDPipe) accountId: string, @Request() req: any) {
    return this.service.get(req.user.id, accountId);
  }

  @Put()
  @BlockedInDemo()
  put(@Param('accountId', ParseUUIDPipe) accountId: string, @Request() req: any, @Body() body: unknown) {
    return this.service.put(req.user.id, accountId, body);
  }

  @Patch('choice-category')
  @BlockedInDemo()
  choice(@Param('accountId', ParseUUIDPipe) accountId: string, @Request() req: any, @Body() body: unknown) {
    return this.service.setChoiceCategory(req.user.id, accountId, body);
  }
}
