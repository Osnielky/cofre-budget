/* Test fixture: the welcome-kit terms as a CardTermsView (test-only helper). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseExtraction } from '../documents/extraction.parse';
import type { CardTermsView, ChoiceCategory } from '../documents/document-types';

const extracted = parseExtraction(readFileSync(join(__dirname, '..', 'documents', 'fixtures', 'welcome-kit.extracted.json'), 'utf8'), '2026-12-15');

export function kitTerms(choice: ChoiceCategory | null = null): CardTermsView {
  return { ...extracted.terms, choiceCategory: choice, sourceDocumentIds: ['d1'], manualFields: [], updatedAt: '2026-12-01T00:00:00.000Z' };
}

export const TODAY = '2026-12-15';
