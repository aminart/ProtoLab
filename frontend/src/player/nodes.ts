/** Les calques d’un écran : les parcourir, les nommer, les placer. Sans état ni React. */
import type { DataRecord, Device, PNode, Screen } from "./types";

export function walkNodes(node: PNode | null | undefined, visit: (node: PNode) => void): void {
  if (!node) return;
  visit(node);
  for (const child of node.children ?? []) walkNodes(child, visit);
}

/** The text of a layer as drawn in the mockup: what a participant typed never gets in. */
export function drawnLabel(node: PNode | null): string {
  if (!node) return "";
  const texts: string[] = [];
  walkNodes(node, (item) => { if (item.type === "text" && item.text) texts.push(item.text); });
  return (node.input?.label || texts.join(" ").trim() || node.name).slice(0, 80);
}

const SECRET = /mot de passe|password|mdp/i;
export const isSecret = (input: PNode | undefined): boolean => Boolean(input && SECRET.test(`${input.input?.label ?? ""} ${input.name}`));

/** The eye drawn in a password field: the icon after the text. One before it (a padlock) is only drawn. */
export function eyeOf(input: PNode | undefined): Set<string> {
  const icons = new Set<string>();
  let after = false;
  const visit = (node: PNode): void => {
    if (node.id === input?.input?.valueText) after = true;
    else if (node.type === "svg" && after) icons.add(node.id);
    (node.children ?? []).forEach(visit);
  };
  if (input) visit(input);
  return icons;
}

export function showValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return String(value);
}

/** Which item of the mockup a record resembles most (same values), for the photos, icons and badges. */
export function originalIndex(record: DataRecord, originals: Record<string, unknown>[]): number {
  let best = -1;
  let score = 0;
  originals.forEach((original, index) => {
    const same = Object.entries(original).filter(([key, value]) => String(record[key] ?? "") === String(value ?? "")).length;
    if (same > score) {
      score = same;
      best = index;
    }
  });
  if (best >= 0) return best;
  let hash = 0;
  for (const char of record.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return originals.length ? hash % originals.length : 0;
}

/** The format of a screen to show: its own, or the other one (desktop beside mobile). */
export function inFormat(screen: Screen, device: Device): Screen {
  const alt = screen.alt;
  if (!alt || !screen.root) return screen;
  const altWider = alt.width > screen.width;
  const wantWide = device === "desktop" || (device === "auto" && typeof window !== "undefined" && window.innerWidth >= 768);
  const useAlt = wantWide === altWider;
  return useAlt ? { ...screen, width: alt.width, height: alt.height, root: alt.root, behaviors: alt.behaviors, groups: alt.groups ?? [] } : screen;
}

/** Without auto layout in Figma, each item of a list is at its own place: the records take these places in order,
 * and go on with the same step after the last one. Null: the list lays its items out itself. */
export function itemPlaces(items: PNode[]): ((index: number) => { left: number; top: number }) | null {
  const at = items.map((item) => ({ left: parseFloat(String(item.style.left ?? "")), top: parseFloat(String(item.style.top ?? "")) }));
  if (at.length < 2 || items.some((item) => item.style.position !== "absolute") || at.some((place) => !Number.isFinite(place.left) || !Number.isFinite(place.top))) return null;
  // A grid: the period is a whole row.
  const row = at.filter((place) => Math.abs(place.top - at[0].top) < 2).length;
  const across = row === at.length;
  const period = across ? 1 : row;
  const step = across ? { left: at[1].left - at[0].left, top: 0 } : { left: 0, top: at[period].top - at[0].top };
  return (index) => {
    if (index < at.length) return at[index];
    const turns = Math.floor((index - at.length) / period) + 1;
    const from = at[at.length - period + ((index - at.length) % period)];
    return { left: from.left + step.left * turns, top: from.top + step.top * turns };
  };
}

/** How tall a screen has to be to show its content: a mockup drawn on a tall phone does not scroll for nothing. */
export function contentHeight(root: PNode, drawn: number): number {
  // Stacked by Figma: the content itself says it.
  if (root.style.display === "flex") return 0;
  let bottom = 0;
  let bar = 0;
  for (const child of root.children ?? []) {
    const top = parseFloat(String(child.style.top ?? ""));
    const tall = parseFloat(String(child.style.height ?? ""));
    if (child.dock ?? child.fixed) {
      if (top > drawn / 2) bar = Math.max(bar, drawn - top);
    } else if (Number.isFinite(top) && Number.isFinite(tall)) bottom = Math.max(bottom, top + tall);
    else return drawn;
  }
  return Math.min(drawn, bottom + bar + 16);
}
