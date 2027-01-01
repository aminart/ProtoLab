/** Ce qu'un texte écrit à la main vient de couper : il ne suit plus les données. */
import type { AutomaticItem, Model } from "../../player/types";
import { findNode, walk } from "./describe";

export interface Cut {
  message: string;
  /** The list it followed, to change its data instead. */
  entity: string | null;
}

/** « Liste de données « Rendez-vous à venir » » → that list. */
function followed(model: Model, item: AutomaticItem): { name: string; label: string } | null {
  const named = /« (.+?) »/.exec(item.label)?.[1];
  const entity = named ? model.entities.find((one) => (one.label || one.name) === named) : undefined;
  return entity ? { name: entity.name, label: entity.label || entity.name } : null;
}

/** What worked by itself before the text was written, and does not any more. */
export function cutBy(before: Model, after: Model, screenId: string, node: string): Cut | null {
  const place = (model: Model) => model.screens.find((screen) => screen.id === screenId);
  // The text itself, or a layer around it.
  const around = new Set<string>();
  walk(place(before)?.root, (item) => { if (findNode(item, node)) around.add(item.id); });
  const on = (model: Model) => (place(model)?.automatic ?? []).filter((item) => item.on);
  const left = new Map(on(after).map((item) => [item.id, item]));
  const covers = (item: AutomaticItem) => item.node === node || Boolean(item.nodes?.includes(node));
  const lost = on(before).filter((item) => {
    const still = left.get(item.id);
    return still ? covers(item) && !covers(still) : covers(item) || around.has(item.node);
  });
  if (!lost.length) return null;
  const list = lost.map((item) => followed(before, item)).find(Boolean) ?? null;
  if (list) return { message: `Ce texte ne suivra plus « ${list.label} ».`, entity: list.name };
  if (lost.some((item) => item.family === "typed")) return { message: "Ce texte ne reprendra plus ce qui a été saisi.", entity: null };
  return { message: `Ce changement retire un automatisme : ${lost[0].label}.`, entity: null };
}
