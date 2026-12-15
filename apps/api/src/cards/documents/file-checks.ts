import { BadRequestException } from '@nestjs/common';
/* What a card document upload may be. Pure; the controller's FileInterceptor
 * caps the body at MAX_PDF_BYTES and the service runs this on every file. */

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 60;

export const PDF_MIME = 'application/pdf';
export const IMAGE_MIMES = ['image/jpeg', 'image/png'] as const;
export const ACCEPTED_MIMES = [PDF_MIME, ...IMAGE_MIMES] as const;

export type UploadKind = 'pdf' | 'image';
export type UploadCheck = { ok: true; kind: UploadKind } | { ok: false; message: string };

export const UNSUPPORTED_TYPE_MESSAGE = 'Unsupported file type. Save it as a PDF or JPEG first.';

/* multer's fileFilter for the upload route. The rejection must be an HttpException: Nest's
   multer adapter only maps MulterError messages, and the global filter turns any other
   Error into a 500 with an error log. */
export function multerFileFilter(_req: unknown, file: { mimetype?: string }, cb: (error: Error | null, accept: boolean) => void): void {
  if ((ACCEPTED_MIMES as readonly string[]).includes((file.mimetype || '').toLowerCase())) cb(null, true);
  else cb(new BadRequestException(UNSUPPORTED_TYPE_MESSAGE), false);
}

export function checkUpload(file: { mimetype: string; size: number }): UploadCheck {
  const mime = (file.mimetype || '').toLowerCase();
  if (mime === PDF_MIME) {
    if (file.size > MAX_PDF_BYTES) return { ok: false, message: 'This PDF is over 20 MB. Export a smaller copy and try again.' };
    return { ok: true, kind: 'pdf' };
  }
  if ((IMAGE_MIMES as readonly string[]).includes(mime)) {
    if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: 'This image is over 5 MB. A smaller photo works just as well.' };
    return { ok: true, kind: 'image' };
  }
  return { ok: false, message: UNSUPPORTED_TYPE_MESSAGE };
}

export function pageLimitMessage(pages: number): string {
  return `This PDF has ${pages} pages; the limit is ${MAX_PDF_PAGES}.`;
}
