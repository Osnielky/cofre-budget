import { BadRequestException, Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { InvestmentsService } from './investments.service';
import { PORTFOLIO_PERIODS, parsePortfolioPeriod } from './portfolio';

/* Trading performance is derived from data the user already pays for, so it is
   open to every plan. Only the live value of open positions (Plaid Holdings) is
   a candidate for gating later. */
@UseGuards(JwtAuthGuard)
@Controller('investments')
export class InvestmentsController {
  constructor(private service: InvestmentsService) {}

  /** `?accountId=` → one account; `?projectId=` → every account the project follows plus the combined result. */
  @Get('performance')
  performance(@Query('accountId') accountId: string | undefined, @Query('projectId') projectId: string | undefined, @Request() req: any) {
    if (projectId) return this.service.performanceForProject(req.user.id, projectId);
    if (accountId) return this.service.performance(req.user.id, accountId);
    throw new BadRequestException('accountId or projectId is required');
  }

  /** Value growth for an investing project (or one account): `?period=` month · ytd (default) · 12m · all,
      or one calendar month as `YYYY-MM` (no later than the current one). */
  @Get('portfolio')
  portfolio(@Query('accountId') accountId: string | undefined, @Query('projectId') projectId: string | undefined, @Query('period') period: string | undefined, @Request() req: any) {
    const p = parsePortfolioPeriod(period, new Date().toISOString().slice(0, 10));
    if (!p) throw new BadRequestException(`period must be one of ${PORTFOLIO_PERIODS.join(', ')} or a month as YYYY-MM up to the current one`);
    if (projectId) return this.service.portfolioForProject(req.user.id, projectId, p);
    if (accountId) return this.service.portfolio(req.user.id, accountId, p);
    throw new BadRequestException('accountId or projectId is required');
  }

  /** Today's positions, priced by the broker where the account is connected: `?refresh=1` skips the 10-minute cache. */
  @Get('holdings')
  holdings(@Query('accountId') accountId: string | undefined, @Query('projectId') projectId: string | undefined, @Query('refresh') refresh: string | undefined, @Request() req: any) {
    const fresh = refresh === '1' || refresh === 'true';
    if (projectId) return this.service.holdingsForProject(req.user.id, projectId, fresh);
    if (accountId) return this.service.holdings(req.user.id, accountId, fresh);
    throw new BadRequestException('accountId or projectId is required');
  }
}
