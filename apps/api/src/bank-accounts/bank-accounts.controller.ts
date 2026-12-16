import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Request, HttpCode } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BankAccountsService } from './bank-accounts.service';
import { CreateBankAccountDto } from './dto/create-bank-account.dto';

@UseGuards(JwtAuthGuard)
@Controller('bank-accounts')
export class BankAccountsController {
  constructor(private service: BankAccountsService) {}

  /* Closed accounts stay out unless the caller asks (Settings, the Transactions / Reports filters). */
  @Get()
  list(@Request() req: any, @Query('includeClosed') includeClosed?: string) {
    return this.service.findAllByUser(req.user.id, { includeClosed: includeClosed === '1' || includeClosed === 'true' });
  }

  @Post()
  create(@Request() req: any, @Body() dto: CreateBankAccountDto) {
    return this.service.create(req.user.id, dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Request() req: any, @Body() dto: Partial<CreateBankAccountDto>) {
    return this.service.update(id, req.user.id, dto);
  }

  /* { closedOn: 'YYYY-MM-DD', source?: 'manual' | 'bank' } closes; { closedOn: null } reopens. */
  @Patch(':id/closure')
  setClosure(@Param('id') id: string, @Request() req: any, @Body() body: unknown) {
    return this.service.setClosure(id, req.user.id, body);
  }

  @Post(':id/still-open')
  @HttpCode(200)
  stillOpen(@Param('id') id: string, @Request() req: any) {
    return this.service.markStillOpen(id, req.user.id);
  }

  @Get(':id/transaction-count')
  async transactionCount(@Param('id') id: string, @Request() req: any) {
    return { count: await this.service.countTransactions(id, req.user.id) };
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id') id: string,
    @Request() req: any,
    @Query('deleteTransactions') deleteTransactions?: string,
  ) {
    return this.service.remove(id, req.user.id, deleteTransactions === 'true');
  }
}
