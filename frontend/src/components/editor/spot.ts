/** Où poser l'étiquette de l'élément choisi sans cacher ce qui l'entoure. */
export interface Rect { left: number; top: number; right: number; bottom: number }

const GAP = 6;
const REACH = 72;

/** Under the element or above it, as near as possible, clear of « others »; else where it hides the least. */
export function labelSpot(box: Rect, size: { width: number; height: number }, area: Rect, others: Rect[]): { left: number; top: number } {
  const left = Math.max(area.left + 4, Math.min(box.left, area.right - size.width - 4));
  let best: { left: number; top: number; hidden: number } | null = null;
  for (let gap = GAP; gap <= REACH; gap += GAP) {
    for (const top of [box.bottom + gap, box.top - gap - size.height]) {
      if (top < area.top + 4 || top + size.height > area.bottom - 4) continue;
      const hidden = others.reduce((sum, other) => sum
        + Math.max(0, Math.min(other.right, left + size.width) - Math.max(other.left, left)) * Math.max(0, Math.min(other.bottom, top + size.height) - Math.max(other.top, top)), 0);
      if (!hidden) return { left, top };
      if (!best || hidden < best.hidden) best = { left, top, hidden };
    }
  }
  // An element as tall as the screen: inside it, at the bottom.
  return best ?? { left, top: Math.max(area.top + 4, Math.min(box.bottom + GAP, area.bottom - size.height - 4)) };
}
