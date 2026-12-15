/* Copy and small rules for the card-documents upload flow. */
import type { DocumentKind } from './types';

const KIND_LABELS: Record<DocumentKind, string> = {
  welcome_kit: 'Welcome kit', agreement: 'Card agreement', rewards_rules: 'Rewards rules',
  score_letter: 'Credit score letter', statement_notice: 'Notice', other: 'Document',
};

export function documentKindLabel(k: DocumentKind): string {
  return KIND_LABELS[k] ?? 'Document';
}

export function upgradeNote(): { title: string; body: string; href: '/pricing' } {
  return {
    title: 'Teach Cofre this card',
    body: "Upload a card's welcome kit or agreement and Ask Cofre learns its rewards, rates, fees and deadlines. Available on Pro and Elite.",
    href: '/pricing',
  };
}

/** How often the page re-reads a pending document. */
export const POLL_MS = 3000;

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/* The Messages API caps an image block at 5 MB; the browser shrinks anything above this first. */
export const DOWNSCALE_OVER_BYTES = 4 * 1024 * 1024;
export const ACCEPT = 'application/pdf,image/jpeg,image/png';

export function needsDownscale(file: { type: string; size: number }): boolean {
  return (file.type === 'image/jpeg' || file.type === 'image/png') && file.size > DOWNSCALE_OVER_BYTES;
}

export function acceptLabel(): string {
  return 'PDF, JPEG or PNG · 20 MB · 60 pages';
}

/** The one action a stored document row offers: review a finished read, wait, or retry. */
export function documentAction(doc: { extractionStatus: string; extracted: unknown | null }): 'review' | 'reading' | 'retry' | null {
  if (doc.extractionStatus === 'pending') return 'reading';
  if (doc.extractionStatus === 'failed') return 'retry';
  if (doc.extractionStatus === 'done' && doc.extracted) return 'review';
  return null;
}

export function extractionErrorLabel(code: string | null): string {
  switch (code) {
    case 'timeout': return 'Reading this document took too long. Try again, or upload a smaller copy.';
    case 'model_error': return 'The document could not be read right now. Try again in a moment.';
    case 'invalid_json':
    case 'invalid_shape':
    default: return 'Cofre could not read this document. A clearer scan or the PDF from the bank usually works.';
  }
}
