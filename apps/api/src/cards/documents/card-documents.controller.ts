import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Request, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PlanGuard } from '../../auth/guards/plan.guard';
import { RequiresPlan } from '../../auth/decorators/require-plan.decorator';
import { BlockedInDemo } from '../../common/demo/blocked-in-demo.decorator';
import { CardDocumentsService, UploadedFile as StoredUpload } from './card-documents.service';
import { CardExtractionService } from './card-extraction.service';
import { CardTermsService } from './card-terms.service';
import { ACCEPTED_MIMES, MAX_PDF_BYTES, UNSUPPORTED_TYPE_MESSAGE } from './file-checks';

/* Card documents are Pro+ (the extraction behind them is metered AI). The demo
 * account can read what the seed gave it, never upload or delete. */
@UseGuards(JwtAuthGuard, PlanGuard)
@RequiresPlan('pro', 'elite')
@Controller('cards/:accountId/documents')
export class CardDocumentsController {
  constructor(private service: CardDocumentsService, private extraction: CardExtractionService, private terms: CardTermsService) {}

  @Get()
  list(@Param('accountId', ParseUUIDPipe) accountId: string, @Request() req: any) {
    return this.service.list(req.user.id, accountId);
  }

  @Post()
  @BlockedInDemo()
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: MAX_PDF_BYTES, files: 1 },
    fileFilter: (_req, file, cb) => {
      if ((ACCEPTED_MIMES as readonly string[]).includes((file.mimetype || '').toLowerCase())) cb(null, true);
      else cb(Object.assign(new Error(UNSUPPORTED_TYPE_MESSAGE), { status: 400 }) as any, false);
    },
  }))
  async upload(@Param('accountId', ParseUUIDPipe) accountId: string, @Request() req: any, @UploadedFile() file?: StoredUpload) {
    /* The allowance is checked before the bytes are kept, so a blocked upload leaves no
       document behind that reads as "nothing extracted" for no visible reason. */
    await this.extraction.assertCanStart(req.user);
    const doc = await this.service.store(req.user.id, accountId, file ?? { originalname: '', mimetype: '', size: 0, buffer: Buffer.alloc(0) });
    return this.extraction.start(req.user, doc.id);
  }

  /** Read (or re-read) a stored document; the answer is the pending view to poll. */
  @Post(':id/extract')
  @BlockedInDemo()
  extract(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.extraction.start(req.user, id);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.get(req.user.id, id);
  }

  @Get(':id/file')
  async file(@Param('id', ParseUUIDPipe) id: string, @Request() req: any, @Res() res: Response) {
    const { data, mimeType, fileName } = await this.service.file(req.user.id, id);
    res.set('Content-Type', mimeType);
    res.set('Content-Disposition', `inline; filename="${asciiName(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.set('Cache-Control', 'private, no-store');
    res.send(data);
  }

  /** The owner confirmed the review sheet: fold the (possibly edited) terms onto the card. */
  @Post(':id/confirm')
  @BlockedInDemo()
  confirm(@Param('accountId', ParseUUIDPipe) accountId: string, @Param('id', ParseUUIDPipe) id: string, @Request() req: any, @Body() body: unknown) {
    return this.terms.confirm(req.user.id, accountId, id, body);
  }

  @Delete(':id')
  @BlockedInDemo()
  remove(@Param('id', ParseUUIDPipe) id: string, @Request() req: any) {
    return this.service.remove(req.user.id, id);
  }
}

function asciiName(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\;]/g, '_');
  return ascii || 'document';
}
