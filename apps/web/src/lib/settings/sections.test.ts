import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_SECTIONS, SETTINGS_TABS, firstTabOf, isSettingsTab, sectionForTab, tabFromSearch,
} from './sections';

const params = (q: Record<string, string>) => ({ get: (k: string) => q[k] ?? null });

describe('SETTINGS_SECTIONS', () => {
  it('is the six sections in reading order, each holding its panels', () => {
    expect(SETTINGS_SECTIONS.map((s) => [s.label, s.panels.map((p) => p.id)])).toEqual([
      ['Profile & security', ['account']],
      ['Accounts & data', ['banks', 'integrations', 'data']],
      ['Categories & rules', ['categories', 'rules', 'recurring', 'projects']],
      ['Billing', ['billing']],
      ['Appearance', ['appearance']],
      ['Help', ['help']],
    ]);
  });

  it('lists every panel id once, with a unique section id and icon', () => {
    expect(new Set(SETTINGS_TABS).size).toBe(SETTINGS_TABS.length);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(6);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.icon)).size).toBe(6);
    for (const s of SETTINGS_SECTIONS) expect(s.description.length).toBeGreaterThan(0);
  });

  it('opens on the first section', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('account');
    expect(sectionForTab(DEFAULT_SETTINGS_TAB).id).toBe('profile');
  });
});

describe('sectionForTab / firstTabOf', () => {
  it('maps a panel to its section and a section to its first panel', () => {
    expect(sectionForTab('rules').id).toBe('categories');
    expect(sectionForTab('data').id).toBe('accounts');
    expect(sectionForTab('billing').id).toBe('billing');
    expect(firstTabOf('accounts')).toBe('banks');
    expect(firstTabOf('categories')).toBe('categories');
    expect(firstTabOf('help')).toBe('help');
  });
});

describe('tabFromSearch', () => {
  it('keeps every ?tab= link the app uses', () => {
    for (const tab of ['billing', 'banks', 'rules', 'help', 'integrations', 'account', 'appearance']) {
      expect(tabFromSearch(params({ tab }))).toBe(tab);
    }
  });

  it('lands Stripe Checkout on Billing whatever else the URL says', () => {
    expect(tabFromSearch(params({ checkout: 'success', tab: 'banks' }))).toBe('billing');
  });

  it('names no panel for an unknown or missing tab', () => {
    expect(tabFromSearch(params({}))).toBeNull();
    expect(tabFromSearch(params({ tab: 'nope' }))).toBeNull();
    expect(isSettingsTab('data')).toBe(true);
    expect(isSettingsTab(undefined)).toBe(false);
  });
});
