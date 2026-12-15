import { describe, it, expect } from 'vitest';
import { acceptLabel, documentAction, documentKindLabel, extractionErrorLabel, needsDownscale, POLL_MS, upgradeNote } from './documents';

describe('documents helpers', () => {
  it('labels document kinds', () => {
    expect(documentKindLabel('welcome_kit')).toBe('Welcome kit');
    expect(documentKindLabel('agreement')).toBe('Card agreement');
    expect(documentKindLabel('rewards_rules')).toBe('Rewards rules');
    expect(documentKindLabel('score_letter')).toBe('Credit score letter');
    expect(documentKindLabel('statement_notice')).toBe('Notice');
    expect(documentKindLabel('other')).toBe('Document');
  });
  it('downscales only large images', () => {
    expect(needsDownscale({ type: 'image/jpeg', size: 5 * 1024 * 1024 })).toBe(true);
    expect(needsDownscale({ type: 'image/png', size: 3 * 1024 * 1024 })).toBe(false);
    expect(needsDownscale({ type: 'application/pdf', size: 15 * 1024 * 1024 })).toBe(false);
  });
  it('states the upgrade note, the accept label and the poll interval', () => {
    expect(upgradeNote()).toEqual({
      title: 'Teach Cofre this card',
      body: "Upload a card's welcome kit or agreement and Ask Cofre learns its rewards, rates, fees and deadlines. Available on Pro and Elite.",
      href: '/pricing',
    });
    expect(acceptLabel()).toBe('PDF, JPEG or PNG · 20 MB · 60 pages');
    expect(POLL_MS).toBe(3000);
  });
  it('names the one action a stored document offers', () => {
    const doc = { extractionStatus: 'done', extracted: { kind: 'welcome_kit' } } as any;
    expect(documentAction(doc)).toBe('review');
    expect(documentAction({ ...doc, extracted: null })).toBeNull();
    expect(documentAction({ extractionStatus: 'pending', extracted: null } as any)).toBe('reading');
    expect(documentAction({ extractionStatus: 'failed', extracted: null } as any)).toBe('retry');
  });
  it('explains extraction errors in plain words', () => {
    expect(extractionErrorLabel('timeout')).toMatch(/took too long/i);
    expect(extractionErrorLabel('invalid_json')).toMatch(/could not read/i);
    expect(extractionErrorLabel('model_error')).toMatch(/try again/i);
    expect(extractionErrorLabel(null)).toMatch(/could not read/i);
  });
});
