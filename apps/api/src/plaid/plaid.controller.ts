import { Controller, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PlanGuard } from '../auth/guards/plan.guard';
import { RequiresPlan } from '../auth/decorators/require-plan.decorator';
import { PlaidService, ExchangeDecision } from './plaid.service';
import { BlockedInDemo } from '../common/demo/blocked-in-demo.decorator';

@UseGuards(JwtAuthGuard, PlanGuard)
@RequiresPlan('pro', 'elite')
@BlockedInDemo()
@Controller('plaid')
export class PlaidController {
  constructor(private service: PlaidService) {}

  @Post('link-token')
  async createLinkToken(@Request() req: any) {
    const linkToken = await this.service.createLinkToken(req.user.id);
    return { link_token: linkToken };
  }

  @Post('exchange/preview')
  previewExchange(
    @Request() req: any,
    @Body() body: { public_token: string; institution_id: string; institution_name: string },
  ) {
    return this.service.previewExchange(
      req.user.id,
      body.public_token,
      body.institution_id,
      body.institution_name,
      req.user.plan,
    );
  }

  @Post('exchange/confirm')
  confirmExchange(
    @Request() req: any,
    @Body() body: { plaid_item_id: string; decisions: ExchangeDecision[] },
  ) {
    return this.service.confirmExchange(req.user.id, body.plaid_item_id, body.decisions);
  }

  @Post('sync/:itemId')
  sync(@Param('itemId') itemId: string, @Request() req: any) {
    return this.service.syncItem(itemId, req.user.id);
  }

  /** Re-download the item's full history from Plaid (cursor reset); returns the counts. */
  @Post('resync/:itemId')
  resync(@Param('itemId') itemId: string, @Request() req: any) {
    return this.service.resyncItemFromScratch(itemId, req.user.id);
  }

  @Post('reconnect-token/:itemId')
  async createReconnectLinkToken(@Param('itemId') itemId: string, @Request() req: any) {
    const linkToken = await this.service.createReconnectLinkToken(req.user.id, itemId);
    return { link_token: linkToken };
  }

  @Post('reconnect/:itemId/complete')
  completeReconnect(@Param('itemId') itemId: string, @Request() req: any) {
    return this.service.completeReconnect(itemId, req.user.id);
  }

  @Post('add-accounts-token/:itemId')
  async createAddAccountsLinkToken(@Param('itemId') itemId: string, @Request() req: any) {
    const linkToken = await this.service.createAddAccountsLinkToken(req.user.id, itemId);
    return { link_token: linkToken };
  }

  @Post('add-accounts/:itemId/complete')
  completeAddAccounts(@Param('itemId') itemId: string, @Request() req: any) {
    return this.service.completeAddAccounts(itemId, req.user.id);
  }

  @Post('liabilities-token/:itemId')
  async createLiabilitiesLinkToken(@Param('itemId') itemId: string, @Request() req: any) {
    const linkToken = await this.service.createLiabilitiesLinkToken(req.user.id, itemId);
    return { link_token: linkToken };
  }

  @Post('liabilities/:itemId/complete')
  async completeLiabilitiesConsent(@Param('itemId') itemId: string, @Request() req: any) {
    await this.service.completeLiabilitiesConsent(itemId, req.user.id);
    return { ok: true };
  }

  @Post('investments-token/:itemId')
  async createInvestmentsLinkToken(@Param('itemId') itemId: string, @Request() req: any) {
    const linkToken = await this.service.createInvestmentsLinkToken(req.user.id, itemId);
    return { link_token: linkToken };
  }

  @Post('investments/:itemId/complete')
  completeInvestmentsConsent(@Param('itemId') itemId: string, @Request() req: any) {
    return this.service.completeInvestmentsConsent(itemId, req.user.id);
  }
}
