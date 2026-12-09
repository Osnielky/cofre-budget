/** Where a small anchored menu goes so it stays fully on screen.
 *
 *  Pure: the caller measures the trigger (`anchor`), the rendered menu (`size`)
 *  and the viewport. The menu opens under the trigger, right-aligned to it;
 *  when that would run past the bottom it flips above, and when neither side
 *  has room it is clamped inside the viewport. An unmeasured menu (height 0)
 *  opens below — measure it after the first paint and call again.
 */
export type MenuAnchor = { top: number; bottom: number; left: number; right: number };
export type MenuSize = { width: number; height: number };
export type Viewport = { width: number; height: number };
export type MenuPlacement = { top: number; left: number; side: 'below' | 'above' };

export const MENU_GAP = 6;
export const MENU_MARGIN = 8;

export function placeMenu(
  anchor: MenuAnchor,
  size: MenuSize,
  viewport: Viewport,
  gap = MENU_GAP,
  margin = MENU_MARGIN,
): MenuPlacement {
  const left = Math.round(
    Math.max(margin, Math.min(anchor.right - size.width, viewport.width - size.width - margin)),
  );

  const below = anchor.bottom + gap;
  const above = anchor.top - gap - size.height;
  const maxTop = Math.max(margin, viewport.height - size.height - margin);

  if (below + size.height <= viewport.height - margin) {
    return { top: Math.round(below), left, side: 'below' };
  }
  if (above >= margin) {
    return { top: Math.round(above), left, side: 'above' };
  }
  return { top: Math.round(Math.min(Math.max(margin, below), maxTop)), left, side: 'below' };
}
