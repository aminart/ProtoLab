/** « Pourquoi ? » : ce qui vient de réagir tout seul pendant un essai, et la raison. */
import type { AutomaticItem, Model, PNode, Screen } from "./types";
import type { PlayerEvent } from "./useRecorder";

/** One reaction: the behaviours of a screen that say the same thing (the texts of one sheet) are turned off together. */
export interface Reaction {
  screen: string;
  ids: string[];
}

const kindOf = (item: AutomaticItem) => item.id.slice(0, item.id.indexOf(":"));
/** What shows by itself when a screen opens. */
const ON_ARRIVAL = ["detail", "picture", "typed", "digest", "total", "state"];
const ON_INPUT = ["search", "field"];

/** The layer and those around it, the nearest first. */
function chain(root: PNode | null | undefined, id: string | undefined): string[] {
  if (!root || !id) return [];
  if (root.id === id) return [id];
  for (const child of root.children ?? []) {
    const found = chain(child, id);
    if (found.length) return [...found, root.id];
  }
  return [];
}

function together(screen: Screen, items: AutomaticItem[]): Reaction[] {
  const groups = new Map<string, string[]>();
  for (const item of items) groups.set(item.label, [...(groups.get(item.label) ?? []), item.id]);
  return [...groups.values()].map((ids) => ({ screen: screen.id, ids }));
}

/**
 * The reactions known after one more thing done: those of a click, then those of the screen it opens.
 * `since`: those of the same moment, already found.
 */
export function follow(model: Model, since: Reaction[], event: PlayerEvent): Reaction[] {
  const screen = model.screens.find((item) => item.id === (event.type === "screen" ? event.overlay ?? event.screen : event.screen));
  const items = (screen?.automatic ?? []).filter((item) => item.on);
  if (!screen) return since;
  if (event.type === "screen") return [...since, ...together(screen, items.filter((item) => ON_ARRIVAL.includes(kindOf(item))))];
  // Refused by the button, because of what the field asks for.
  if (event.type === "error") return [...since, ...together(screen, items.filter((item) => kindOf(item) === "rule" && item.node === event.node))];
  if (event.type === "miss") return [];
  if (event.type === "input") return together(screen, items.filter((item) => ON_INPUT.includes(kindOf(item)) && item.node === event.node).sort((a, b) => ON_INPUT.indexOf(kindOf(a)) - ON_INPUT.indexOf(kindOf(b))));
  for (const node of chain(screen.root, event.node)) {
    const own = items.filter((item) => !ON_ARRIVAL.includes(kindOf(item)) && !["rule", "count", "dock", "list", "sort"].includes(kindOf(item)) && (item.node === node || item.nodes?.includes(node)));
    if (own.length) return together(screen, own);
  }
  return [];
}
