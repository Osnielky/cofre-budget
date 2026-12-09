import { describe, it, expect } from 'vitest';
import { placeMenu } from './menuPlacement';

const viewport = { width: 1440, height: 800 };
const size = { width: 210, height: 130 };

describe('placeMenu', () => {
  it('opens under the trigger, right-aligned to it, when there is room below', () => {
    const anchor = { top: 300, bottom: 324, left: 1200, right: 1224 };
    expect(placeMenu(anchor, size, viewport)).toEqual({ top: 330, left: 1014, side: 'below' });
  });

  it('flips above the trigger when the menu would run past the bottom of the viewport', () => {
    const anchor = { top: 740, bottom: 764, left: 1200, right: 1224 };
    // 764 + 6 + 130 = 900 > 800 − margin, so it goes above: 740 − 6 − 130 = 604
    expect(placeMenu(anchor, size, viewport)).toEqual({ top: 604, left: 1014, side: 'above' });
  });

  it('keeps the menu inside the viewport when neither side has room', () => {
    const short = { width: 1440, height: 200 };
    const anchor = { top: 60, bottom: 84, left: 1200, right: 1224 };
    // below: 90 + 130 > 192; above: 60 − 6 − 130 < 8 → clamped to the bottom margin
    const pos = placeMenu(anchor, size, short);
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.top + size.height).toBeLessThanOrEqual(short.height - 8);
  });

  it('never pushes the menu past the left or right edge', () => {
    const atLeft = { top: 300, bottom: 324, left: 10, right: 34 };
    expect(placeMenu(atLeft, size, viewport).left).toBe(8);
    const atRight = { top: 300, bottom: 324, left: 1430, right: 1454 };
    expect(placeMenu(atRight, size, viewport).left).toBe(1440 - 210 - 8);
  });

  it('treats an unmeasured menu (height 0) as opening below', () => {
    const anchor = { top: 300, bottom: 324, left: 1200, right: 1224 };
    expect(placeMenu(anchor, { width: 210, height: 0 }, viewport).side).toBe('below');
  });
});
