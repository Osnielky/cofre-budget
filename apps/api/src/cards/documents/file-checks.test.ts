import { BadRequestException } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import { checkUpload, multerFileFilter, MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_PDF_PAGES } from './file-checks';

const MB = 1024 * 1024;

describe('checkUpload', () => {
  it('accepts a PDF up to 20 MB', () => {
    expect(checkUpload({ mimetype: 'application/pdf', size: 20 * MB })).toEqual({ ok: true, kind: 'pdf' });
    expect(MAX_PDF_BYTES).toBe(20 * MB);
    expect(MAX_PDF_PAGES).toBe(60);
  });
  it('names the limit for a PDF over 20 MB', () => {
    const r = checkUpload({ mimetype: 'application/pdf', size: 20 * MB + 1 });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toContain('20 MB');
  });
  it('accepts a JPEG or PNG up to 5 MB and names the limit above it', () => {
    expect(checkUpload({ mimetype: 'image/jpeg', size: 5 * MB })).toEqual({ ok: true, kind: 'image' });
    expect(checkUpload({ mimetype: 'image/png', size: 100 })).toEqual({ ok: true, kind: 'image' });
    expect(MAX_IMAGE_BYTES).toBe(5 * MB);
    const r = checkUpload({ mimetype: 'image/jpeg', size: 6 * MB });
    expect(r.ok === false && r.message).toContain('5 MB');
  });
  it('refuses HEIC and anything else with the save-as message', () => {
    const r = checkUpload({ mimetype: 'image/heic', size: 100 });
    expect(r.ok === false && r.message).toBe('Unsupported file type. Save it as a PDF or JPEG first.');
    expect(checkUpload({ mimetype: 'text/plain', size: 10 }).ok).toBe(false);
  });
});

describe('multerFileFilter', () => {
  it('rejects an unsupported type with a 400 the exception filter passes through, never a 500', () => {
    const cb = vi.fn();
    multerFileFilter({}, { mimetype: 'text/plain' }, cb);
    expect(cb.mock.calls[0][0]).toBeInstanceOf(BadRequestException);
    expect(cb.mock.calls[0][1]).toBe(false);
    const ok = vi.fn();
    multerFileFilter({}, { mimetype: 'application/pdf' }, ok);
    expect(ok).toHaveBeenCalledWith(null, true);
  });
});
