/** Des modèles inventés, réduits à ce que lit la logique testée. */
import type { Behaviors, Entity, Model, PNode, Screen, TableBinding } from "../../src/player/types";

export const text = (id: string, value: string, extra: Partial<PNode> = {}): PNode => ({ id, name: id, type: "text", style: {}, text: value, ...extra });
export const box = (id: string, children: PNode[] = [], extra: Partial<PNode> = {}): PNode => ({ id, name: id, type: "box", style: {}, children, ...extra });

export const screen = (id: string, name: string, children: PNode[] = [], behaviors: Behaviors = {}): Screen => ({
  id, name, module: "", kind: "figma", width: 390, height: 844, root: box(`${id}-root`, children), links: [], behaviors,
});

export const plants: Entity = {
  name: "plantes", label: "Plantes",
  fields: [
    { name: "nom", label: "Nom", type: "text" },
    { name: "famille", label: "Famille", type: "text" },
    { name: "prix", label: "Prix", type: "number" },
    { name: "arrivee", label: "Arrivée", type: "date" },
  ],
} as Entity;

export const seed = {
  plantes: [
    { id: "p1", nom: "Fougère", famille: "Ombre", prix: 12, arrivee: "2027-03-02" },
    { id: "p2", nom: "Cactus", famille: "Soleil", prix: 8.5, arrivee: "2027-01-15" },
    { id: "p3", nom: "Érable", famille: "Soleil", prix: 40, arrivee: "2027-02-10" },
  ],
};

export function model(extra: Partial<Model> = {}): Model {
  return {
    project: "Jardinerie", start: "accueil", theme: {}, entities: [plants], seed: structuredClone(seed),
    screens: [screen("accueil", "Accueil"), screen("panier", "Mon panier"), screen("merci", "Merci")],
    ...extra,
  } as unknown as Model;
}

/** Three rows drawn by hand, filtered by family, and the row of what the visitor makes. */
export const table = (): TableBinding => ({
  entity: "plantes",
  rows: [
    { node: "r1", record: "p1", cells: { r1a: ["nom"], r1b: ["famille", "prix"] }, values: { nom: "Fougère", famille: "Ombre", prix: "12" }, visible: "voir-ombre", inner: ["ouvert-1"] },
    { node: "r2", record: "p2", cells: { r2a: ["nom"], r2b: ["famille", "prix"] }, values: { nom: "Cactus", famille: "Soleil", prix: "8,5" }, visible: "voir-soleil", inner: ["ouvert-2"] },
    { node: "r3", record: "p3", cells: { r3a: ["nom"], r3b: ["famille", "prix"] }, values: { nom: "Érable", famille: "Soleil", prix: "40" }, visible: "voir-soleil", inner: ["ouvert-3"] },
    { node: "r4", cells: { r4a: ["nom"] }, values: { nom: "Lierre", famille: "Ombre", prix: "5" }, visible: "voir-ajout", inner: [], created: { nom: "choix-nom" } },
  ],
});
