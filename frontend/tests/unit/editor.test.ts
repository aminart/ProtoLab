import { expect, test } from "vitest";
import { cutBy } from "../../src/components/editor/cut";
import { nodeKind, withLink, withNode } from "../../src/components/editor/describe";
import { brought, filledIn, giversOf, hiddenAtStart, passedFrom } from "../../src/components/editor/kept";
import { choicesOf, likelyChoices, searchChoices } from "../../src/components/editor/shows";
import { labelSpot } from "../../src/components/editor/spot";
import { readiness } from "../../src/components/editor/readiness";
import { isContext } from "../../src/lib/importFolder";
import { mergePrototype, sameDrawing } from "../../src/lib/prototype";
import type { AutomaticItem, Model, PNode } from "../../src/player/types";
import { box, model, screen, text } from "./models";

const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test("les écrans inchangés restent les mêmes objets après un changement", () => {
  const last = model();
  const changed = { ...last.screens[1], name: "Panier" };
  const next = mergePrototype({ ...wire(last), generated_at: "plus tard", screens: [{ id: "accueil", same: true }, wire(changed), { id: "merci", same: true }] }, last);
  expect(next.screens.map((item) => item.name)).toEqual(["Accueil", "Panier", "Merci"]);
  expect(next.screens[0]).toBe(last.screens[0]);
  expect(next.screens[1]).not.toBe(last.screens[1]);
  expect(next.seed).toBe(last.seed);
  expect(sameDrawing(last, next)).toBe(true);
  const data = mergePrototype({ ...wire(last), seed: {}, screens: last.screens.map(({ id }) => ({ id, same: true as const })) }, last);
  expect(sameDrawing(last, data)).toBe(false);
});

test("un texte et un lien se montrent avant la réponse du serveur", () => {
  const before = screen("a", "A", [box("carte", [text("titre", "Avant")]), box("autre")]);
  const root = withNode(before.root!, "titre", (node) => ({ ...node, text: "Après" }));
  expect(root.children![0].children![0].text).toBe("Après");
  expect(root.children![1]).toBe(before.root!.children![1]);
  expect(withLink(before, "carte", "merci").behaviors.actions!.carte).toMatchObject({ type: "navigate", target: "merci" });
  expect(withLink(before, "carte", "back").behaviors.actions!.carte).toMatchObject({ type: "back", target: null });
  expect(withLink(withLink(before, "carte", "merci"), "carte", null).behaviors.actions).toEqual({});
});

test("ce qu’un texte réécrit ne suit plus est dit avec sa liste", () => {
  const item: AutomaticItem = { id: "digest:carte", node: "carte", nodes: ["titre", "date"], family: "counts", label: "Montre le prochain élément de « Plantes »", why: "", on: true };
  const nodes = [box("carte", [text("titre", "Fougère"), text("date", "2 mars")]), text("libre", "Bonjour")];
  const on = (items: AutomaticItem[]): Model => model({ screens: [{ ...screen("accueil", "Accueil", nodes), automatic: items }] });
  expect(cutBy(on([item]), on([]), "accueil", "titre")).toEqual({ message: "Ce texte ne suivra plus «\u00a0Plantes\u00a0».", entity: "plantes" });
  expect(cutBy(on([item]), on([{ ...item, nodes: ["date"] }]), "accueil", "titre")?.entity).toBe("plantes");
  expect(cutBy(on([item]), on([item]), "accueil", "titre")).toBeNull();
  expect(cutBy(on([item]), on([item]), "accueil", "libre")).toBeNull();
  expect(cutBy(on([{ ...item, on: false }]), on([]), "accueil", "titre")).toBeNull();
});

test("un élément qu’on clique est un bouton, même sans nom qui le dise", () => {
  expect(nodeKind(box("cadre", [text("t", "Voir")], { nav: { kind: "navigate", screen: "merci" } }))).toBe("Bouton");
  expect(nodeKind(box("cadre", [text("t", "Voir")]), true)).toBe("Bouton");
  expect(nodeKind(box("carte", [text("t", "Olivier"), text("p", "40 €")]), true)).toBe("Carte cliquable");
  expect(nodeKind(box("cadre", [text("t", "Voir")]))).toBe("Élément");
});

test("un bloc pâle dit quel clic le montre", () => {
  const click = (lit: boolean): Partial<PNode> => ({ reactions: [{ trigger: "click", actions: [{ kind: "setvar", variable: "v", value: { lit } }] }] } as Partial<PNode>);
  const shown = model({
    figma_variables: { v: { name: "rdv/annulé", type: "BOOLEAN", collection: "c", values: { m: false } } },
    figma_collections: { c: { name: "C", default: "m", modes: [{ id: "m", name: "M" }] } },
    screens: [screen("accueil", "Accueil", [box("bloc", [text("dedans", "Annulé")], { vars: { visible: "v" } }), box("ferme", [], click(false))]), screen("detail", "Détail", [box("annuler", [text("t", "Annuler")], click(true))])],
  } as unknown as Partial<Model>);
  const [home] = shown.screens;
  const found = hiddenAtStart(shown, home, home.root!.children![0].children![0]);
  expect(found?.by.map((item) => [item.name, item.node.id])).toEqual([["Détail", "annuler"]]);
  expect(hiddenAtStart(shown, home, home.root!.children![1])).toBeNull();
});

test("un document est le contexte de l’app, ou la spec d’un écran", () => {
  expect(isContext("contexte.md", "# App")).toBe(true);
  expect(isContext("app.md", "# App\n\n```mermaid\nflowchart TD\n```\n")).toBe(true);
  expect(isContext("nouvelle-demande.md", "# Nouvelle demande")).toBe(false);
});

test("une barre de menu dont les entrées mènent quelque part n’est pas un bouton sans effet", () => {
  const entry = (id: string, to?: string) => box(id, [text(`${id}-t`, id)], to ? { nav: { kind: "navigate", screen: to } } : {});
  const titles = (...entries: PNode[]) => readiness(model({ screens: [screen("accueil", "Accueil", [box("menu", entries, { role: "button" })]), screen("panier", "Mon panier")] }), 0).map((issue) => issue.title);
  expect(titles(entry("un", "panier"))).not.toContain("« Accueil » : 1 bouton sans effet");
  expect(titles(entry("un"))).toContain("« Accueil » : 1 bouton sans effet");
});

test("l’élément dit ce que son clic apporte, et le texte d’où il vient", () => {
  const keeps = (...names: string[]): Partial<PNode> => ({ reactions: [{ trigger: "click", actions: names.map((variable) => ({ kind: "setvar", variable, value: { lit: variable } })) }] } as Partial<PNode>);
  const visits = model({
    figma_variables: Object.fromEntries(["jour", "heure", "note"].map((name) => [name, { name: `rdv/${name}`, type: "STRING", collection: "c", values: { m: "" } }])),
    screens: [
      screen("horaires", "Horaires", [box("neuf", [text("t", "09:00")], keeps("jour", "heure", "note"))]),
      screen("recap", "Récapitulatif", [text("j", "Lundi", { vars: { text: "jour" } }), text("h", "09:00", { vars: { text: "heure" } }), text("fixe", "Merci")]),
    ],
  } as unknown as Partial<Model>);
  const [hours, summary] = visits.screens;
  const nine = hours.root!.children![0];
  expect(brought(visits, hours, nine, "recap")).toBe("Jour et Heure");
  expect(brought(visits, hours, nine, "horaires")).toBeNull();
  expect(brought(visits, hours, nine, null)).toBeNull();
  const [day, , fixed] = summary.root!.children!;
  expect(giversOf(visits, summary, day)).toEqual([{ screen: "horaires", name: "Horaires", node: "neuf", count: 1 }]);
  expect(giversOf(visits, summary, fixed)).toEqual([]);
  expect(passedFrom(visits, hours)).toMatchObject([{ nodes: [{ id: "neuf" }], values: "Jour, Heure", to: [{ screen: "recap" }] }]);
  expect(filledIn(visits, summary).map((item) => item.value)).toEqual(["Jour", "Heure"]);
});

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

test("l’étiquette de l’élément choisi reste contre lui, sans cacher ce qui l’entoure", () => {
  const area = rect(0, 0, 800, 600);
  const size = { width: 150, height: 30 };
  const date = rect(300, 300, 180, 14);
  expect(labelSpot(date, size, area, [])).toEqual({ left: 300, top: 320 });
  // Something under it and above it: beside it.
  expect(labelSpot(date, size, area, [rect(300, 320, 30, 10), rect(300, 285, 80, 10)])).toEqual({ left: 486, top: 292 });
  // At the bottom of the screen, above.
  expect(labelSpot(rect(700, 570, 90, 20), size, area, [])).toEqual({ left: 646, top: 534 });
  // In a tight menu: a small arrow, next to it.
  const menu = [rect(20, 100, 120, 20), rect(20, 160, 120, 20), rect(190, 0, 600, 600)];
  const entry = rect(20, 130, 120, 20);
  expect(labelSpot(entry, size, area, menu)).toEqual({ left: 146, top: 125, small: true });
  // What a click passes on is written anyway, tied by a line.
  const spot = labelSpot(entry, size, area, menu, true);
  expect(spot.small).toBeUndefined();
  expect(spot.line!.top + spot.line!.height === spot.top || spot.line!.top === spot.top + size.height).toBe(true);
});

test("« Affiche » montre d’abord les données qui conviennent au texte", () => {
  const entity = (name: string) => ({ name, label: name.toUpperCase(), fields: ["nom", "lieu", "jour", "statut"].map((field) => ({ name: field, label: field, type: "text" })) });
  const plants = model({ entities: ["visites", "factures", "patients"].map(entity), seed: { visites: [{ id: "1", nom: "Cardiologie", lieu: "Bâtiment A" }], factures: [{ id: "2", nom: "Juin" }], patients: [] } } as unknown as Partial<Model>);
  const all = choicesOf(plants.entities, [{ name: "email", label: "E-mail", screen: "Ailleurs" }]);
  const shown = (content: string, current = "") => likelyChoices(all, plants, plants.screens[0], content, current).map((item) => item.value);
  expect(shown("Cardiologie")).toEqual(["field|visites|nom"]);
  expect(shown("Rien de connu")).toEqual([]);
  expect(shown("Rien de connu", "count|patients")).toEqual(["count|patients"]);
  expect(likelyChoices(all.slice(0, 5), plants, plants.screens[0], "x", "")).toHaveLength(5);
  expect(searchChoices(all, "NOM factures").map((item) => item.value)).toContain("field|factures|nom");
  expect(searchChoices(all, "zzz")).toEqual([]);
});
