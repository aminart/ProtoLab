/** Les blocs d'un écran, libre ou venu de Figma : chercher, ajouter, déplacer, supprimer. Chaque fonction rend une nouvelle liste. */
import type { BlockKind, FreeBlock } from "../../lib/types";

export const KIND_LABEL: Record<BlockKind, string> = {
  text: "Texte", button: "Bouton", input: "Champ", checkbox: "Case à cocher", image: "Image", divider: "Ligne", spacer: "Espace", box: "Groupe", component: "Composant", react: "Composant React",
};

export const SIZES: [string, number, number][] = [
  ["iPhone", 390, 844], ["Android", 412, 915], ["Tablette", 820, 1180], ["Ordinateur", 1440, 900],
];

export interface Place {
  /** The group, or null for the screen itself. */
  parent: string | null;
  index: number;
}

const newId = (): string => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function newBlock(kind: BlockKind, more: Partial<FreeBlock> = {}): FreeBlock {
  const base: FreeBlock = { id: newId(), kind, width: kind === "button" || kind === "component" ? "auto" : "fill", height: "auto" };
  const own: Partial<Record<BlockKind, Partial<FreeBlock>>> = {
    text: { text: "Votre texte", size: "body", align: "start" }, button: { text: "Continuer", look: "primary", width: "fill" },
    input: { label: "Nom du champ", placeholder: "Écrivez ici" }, checkbox: { label: "J’accepte les conditions" }, image: { radius: 8 },
    box: { direction: "row", gap: 12, padding: 0, align: "center", justify: "start", radius: 0, children: [] }, react: { props: {} },
    component: { props: {}, texts: {} },
  };
  return { ...base, ...own[kind], ...more };
}

export function find(blocks: FreeBlock[], id: string | null): FreeBlock | null {
  for (const block of blocks) {
    if (block.id === id) return block;
    const inside = find(block.children ?? [], id);
    if (inside) return inside;
  }
  return null;
}

export function placeOf(blocks: FreeBlock[], id: string, parent: string | null = null): Place | null {
  const index = blocks.findIndex((block) => block.id === id);
  if (index >= 0) return { parent, index };
  for (const block of blocks) {
    const inside = placeOf(block.children ?? [], id, block.id);
    if (inside) return inside;
  }
  return null;
}

export const childrenOf = (blocks: FreeBlock[], parent: string | null): FreeBlock[] => (parent === null ? blocks : find(blocks, parent)?.children ?? []);

/** Changes the list of children of a group (or of the screen). */
function within(blocks: FreeBlock[], parent: string | null, change: (children: FreeBlock[]) => FreeBlock[]): FreeBlock[] {
  if (parent === null) return change(blocks);
  return blocks.map((block) => (block.id === parent ? { ...block, children: change(block.children ?? []) } : block.children ? { ...block, children: within(block.children, parent, change) } : block));
}

export function patch(blocks: FreeBlock[], id: string, change: Partial<FreeBlock>): FreeBlock[] {
  return blocks.map((block) => (block.id === id ? { ...block, ...change } : block.children ? { ...block, children: patch(block.children, id, change) } : block));
}

export function insert(blocks: FreeBlock[], place: Place, block: FreeBlock): FreeBlock[] {
  return within(blocks, place.parent, (children) => [...children.slice(0, place.index), block, ...children.slice(place.index)]);
}

export function remove(blocks: FreeBlock[], id: string): FreeBlock[] {
  return blocks.filter((block) => block.id !== id).map((block) => (block.children ? { ...block, children: remove(block.children, id) } : block));
}

/** Moves a block to a place given among the blocks as they are now. */
export function move(blocks: FreeBlock[], id: string, place: Place): FreeBlock[] {
  const block = find(blocks, id);
  const from = placeOf(blocks, id);
  if (!block || !from || place.parent === id || find(block.children ?? [], place.parent)) return blocks;
  const index = from.parent === place.parent && from.index < place.index ? place.index - 1 : place.index;
  if (from.parent === place.parent && from.index === index) return blocks;
  const { x: _x, y: _y, ...flowing } = block;
  return insert(remove(blocks, id), { parent: place.parent, index }, place.parent === null ? block : flowing);
}

/** A copy with its own ids: the interactions stay on the original. */
export const copy = (block: FreeBlock): FreeBlock => ({
  ...block, id: newId(), ...(block.x !== undefined ? { x: block.x + 16, y: (block.y ?? 0) + 16 } : {}), ...(block.children ? { children: block.children.map(copy) } : {}),
});

/** Where a block goes on a screen, said with its layers: in which one, and after which. */
export interface Spot {
  container: string;
  /** The layer before it (none: first). */
  after: string | null;
  /** In a layer without auto layout: its position. */
  x?: number;
  y?: number;
}

/** Without a block, in a mockup of Figma: the blocks that held on to it hold on to what was before it. */
function release(blocks: FreeBlock[], id: string): FreeBlock[] {
  const gone = blocks.find((block) => block.id === id);
  return remove(blocks, id).map((block) => (gone && block.after === id ? { ...block, after: gone.after } : block));
}

/** Removes a block, wherever it is. */
export const drop = (blocks: FreeBlock[], id: string): FreeBlock[] => release(blocks, id);

/**
 * Puts a block (new, or already there) at a spot. A free screen is made of blocks only: `root` is its
 * frame. In a mockup of Figma, a block outside a group keeps the layer it is in and the one before it.
 */
export function put(blocks: FreeBlock[], block: FreeBlock, spot: Spot, free: string | null): FreeBlock[] {
  if (spot.container === block.id || spot.after === block.id || find(block.children ?? [], spot.container)) return blocks;
  const { x: _x, y: _y, in: _in, after: _after, ...own } = block;
  const placed: FreeBlock = spot.x === undefined ? own : { ...own, x: spot.x, y: spot.y, ...(own.width === "fill" ? { width: 320 } : {}) };
  const rest = release(blocks, block.id);
  const parent = find(rest, spot.container);
  if (parent || spot.container === free) {
    const siblings = childrenOf(rest, parent ? parent.id : null);
    return insert(rest, { parent: parent ? parent.id : null, index: spot.after === null ? 0 : siblings.findIndex((item) => item.id === spot.after) + 1 }, placed);
  }
  // Last in the list: the closest to the layer before it.
  return [...rest, { ...placed, in: spot.container, after: spot.after }];
}

/** The groups a block can go in, with their depth. */
export function groups(blocks: FreeBlock[], except: string | null, depth = 0): { id: string; depth: number }[] {
  return blocks.flatMap((block) => (block.kind === "box" && block.id !== except ? [{ id: block.id, depth }, ...groups(block.children ?? [], except, depth + 1)] : []));
}
