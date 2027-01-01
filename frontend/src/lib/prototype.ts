/** Le prototype tel que le serveur l'envoie après un changement : seulement les écrans changés. */
import type { Model, Screen } from "../player/types";

export type SentPrototype = Omit<Model, "screens"> & { copy: string; screens: (Screen | { id: string; same: true })[] };

/** Puts back the screens the server only named. What is the same stays the same object: nothing that shows it is drawn again. */
export function mergePrototype(sent: Omit<SentPrototype, "copy">, last: Model | null): Model {
  const known = new Map((last?.screens ?? []).map((screen) => [screen.id, screen]));
  const merged = { ...sent, screens: sent.screens.map((screen) => ("same" in screen ? known.get(screen.id)! : screen)) } as Model;
  if (last) {
    for (const key of Object.keys(merged) as (keyof Model)[]) {
      if (key !== "screens" && typeof merged[key] === "object" && JSON.stringify(merged[key]) === JSON.stringify(last[key])) Object.assign(merged, { [key]: last[key] });
    }
  }
  return merged;
}

/** The same picture: a miniature is drawn again only when its screen, the data or the look changed. */
export const sameDrawing = (one: Model, other: Model): boolean =>
  one === other || (Object.keys(other) as (keyof Model)[]).every((key) => key === "screens" || key === "generated_at" || key === "automatic" || one[key] === other[key]);
