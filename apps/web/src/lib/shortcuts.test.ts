import { describe, expect, it } from 'vitest';
import { ARM_MS, GO_KEYS, GO_KEY_PAGES, IDLE, isEditableTarget, isMacPlatform, isPaletteChord, modKeyLabel, reduceShortcut, shortcutFor } from './shortcuts';

describe('go keys', () => {
  it('cover every page of the map (minus Admin) with distinct keys', () => {
    const keys = GO_KEYS.map((k) => k.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const href of GO_KEY_PAGES) expect(GO_KEYS.some((k) => k.href === href), href).toBe(true);
  });

  it('shortcutFor gives the two keys shown in the palette', () => {
    expect(shortcutFor('/dashboard')).toEqual(['G', 'D']);
    expect(shortcutFor('/debts')).toEqual(['G', 'L']);
    expect(shortcutFor('/admin')).toBeNull();
  });
});

describe('reduceShortcut', () => {
  it('g then a page key navigates, within the arming window', () => {
    const armed = reduceShortcut(IDLE, 'g', 1000);
    expect(armed).toEqual({ state: { armedAt: 1000 } });
    expect(reduceShortcut(armed.state, 't', 1000 + ARM_MS)).toEqual({ state: IDLE, go: '/transactions' });
    expect(reduceShortcut(armed.state, 'T', 1200)).toEqual({ state: IDLE, go: '/transactions' });
  });

  it('g then an unknown key, or a key after the window, does nothing and disarms', () => {
    const armed = reduceShortcut(IDLE, 'g', 1000);
    expect(reduceShortcut(armed.state, 'x', 1100)).toEqual({ state: IDLE });
    const late = reduceShortcut(armed.state, 't', 1000 + ARM_MS + 1);
    expect(late.go).toBeUndefined();
  });

  it('g g goes to Goals and n opens a new transaction', () => {
    const armed = reduceShortcut(IDLE, 'g', 0);
    expect(reduceShortcut(armed.state, 'g', 10).go).toBe('/goals');
    expect(reduceShortcut(IDLE, 'n', 0)).toEqual({ state: IDLE, action: 'new-transaction' });
  });

  it('a lone page key or a named key does nothing', () => {
    expect(reduceShortcut(IDLE, 't', 0)).toEqual({ state: IDLE });
    expect(reduceShortcut(IDLE, 'Escape', 0)).toEqual({ state: IDLE });
  });
});

describe('guards', () => {
  it('the palette chord is ⌘K or Ctrl+K, not Alt+K or a bare k', () => {
    expect(isPaletteChord({ key: 'k', metaKey: true, ctrlKey: false })).toBe(true);
    expect(isPaletteChord({ key: 'K', metaKey: false, ctrlKey: true })).toBe(true);
    expect(isPaletteChord({ key: 'k', metaKey: false, ctrlKey: true, altKey: true })).toBe(false);
    expect(isPaletteChord({ key: 'k', metaKey: false, ctrlKey: false })).toBe(false);
  });

  it('typing in a field never triggers a single-key shortcut', () => {
    expect(isEditableTarget({ tagName: 'input' })).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: false })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('labels the modifier by platform', () => {
    expect(isMacPlatform('MacIntel')).toBe(true);
    expect(isMacPlatform('iPhone')).toBe(true);
    expect(isMacPlatform('Win32')).toBe(false);
    expect(isMacPlatform(undefined)).toBe(false);
    expect(modKeyLabel(true)).toBe('⌘');
    expect(modKeyLabel(false)).toBe('Ctrl');
  });
});
