/** Où poser l'étiquette de l'élément choisi : tout près de lui, sans cacher ce qui l'entoure. */
export interface Rect { left: number; top: number; right: number; bottom: number }
export interface Size { width: number; height: number }
export interface Spot {
  left: number;
  top: number;
  /** No room for its words: an arrow alone, which opens under the pointer. */
  small?: boolean;
  /** Further away: the line that ties it to its element. */
  line?: { left: number; top: number; height: number };
}

const GAP = 6;
const NEAR = 12;
const REACH = 72;

/** « far »: what it says matters enough to be written further away rather than shortened. */
export function labelSpot(box: Rect, size: Size, area: Rect, others: Rect[], far = false): Spot {
  const across = (left: number, width: number) => Math.max(area.left + 4, Math.min(left, area.right - width - 4));
  const inside = (left: number, top: number, { width, height }: Size) => left >= area.left + 4 && left + width <= area.right - 4 && top >= area.top + 4 && top + height <= area.bottom - 4;
  const hidden = (left: number, top: number, { width, height }: Size) => others.reduce((sum, other) => sum
    + Math.max(0, Math.min(other.right, left + width) - Math.max(other.left, left)) * Math.max(0, Math.min(other.bottom, top + height) - Math.max(other.top, top)), 0);
  const around = (at: Size, gap: number): [number, number][] => [[across(box.left, at.width), box.bottom + gap], [across(box.left, at.width), box.top - gap - at.height]];
  const sides = (at: Size): [number, number][] => [[box.right + GAP, (box.top + box.bottom - at.height) / 2], [box.left - GAP - at.width, (box.top + box.bottom - at.height) / 2]];
  const free = (at: Size, places: [number, number][]) => places.find(([left, top]) => inside(left, top, at) && !hidden(left, top, at));

  const near = free(size, [...around(size, GAP), ...sides(size), ...around(size, NEAR)]);
  if (near) return { left: near[0], top: near[1] };

  for (let gap = NEAR + GAP; far && gap <= REACH; gap += GAP) {
    const found = free(size, around(size, gap));
    if (!found) continue;
    const [left, top] = found;
    const under = top >= box.bottom;
    return { left, top, line: { left: Math.max(left, box.left) + 14, top: under ? box.bottom : top + size.height, height: under ? top - box.bottom : box.top - top - size.height } };
  }

  const dot = { width: size.height, height: size.height };
  const places = [...sides(dot), ...around(dot, GAP), [box.right - dot.width / 2, box.top - dot.height / 2], [box.left - dot.width / 2, box.top - dot.height / 2]] as [number, number][];
  const least = places.filter(([left, top]) => inside(left, top, dot)).map(([left, top]) => ({ left, top, cost: hidden(left, top, dot) })).sort((a, b) => a.cost - b.cost)[0];
  // An element as large as the screen: inside it, at the bottom.
  return least ? { left: least.left, top: least.top, small: true } : { left: across(box.left, size.width), top: Math.max(area.top + 4, Math.min(box.bottom + GAP, area.bottom - size.height - 4)) };
}
