import { describe, expect, it } from "vitest";
import type { AutomaticItem, Model } from "../../src/player/types";
import { follow } from "../../src/player/why";

const item = (id: string, label: string, more: Partial<AutomaticItem> = {}): AutomaticItem => ({ id, node: id.slice(id.indexOf(":") + 1), family: "", label, why: "", on: true, ...more });
const layer = (id: string, ...children: unknown[]) => ({ id, name: id, type: "box", style: {}, children });
const model = {
  screens: [
    { id: "liste", root: layer("r", layer("filtres", layer("puce", layer("mot"))), layer("carte"), layer("envoi"), layer("champ")), automatic: [
      item("chips:filtres", "Filtre", { nodes: ["puce"] }), item("submit:envoi", "Vérifie"), item("rule:champ", "Attend un e-mail"), item("search:champ", "Cherche"), item("list:r", "Liste")] },
    { id: "fiche", root: layer("f", layer("nom"), layer("prix")), automatic: [item("detail:nom", "Suit"), item("detail:prix", "Suit"), item("typed:mot", "Reprend", { on: false })] },
  ],
} as unknown as Model;

describe("ce qui vient de réagir", () => {
  it("part du calque cliqué et remonte", () => {
    expect(follow(model, [], { type: "click", screen: "liste", node: "mot" })).toEqual([{ screen: "liste", ids: ["chips:filtres"] }]);
  });
  it("ne dit rien d’un clic que la maquette explique", () => {
    expect(follow(model, [], { type: "click", screen: "liste", node: "carte" })).toEqual([]);
  });
  it("ajoute ce que montre l’écran ouvert, sans ce qui est désactivé", () => {
    const sent = follow(model, [], { type: "click", screen: "liste", node: "envoi" });
    expect(follow(model, sent, { type: "screen", screen: "fiche" })).toEqual([{ screen: "liste", ids: ["submit:envoi"] }, { screen: "fiche", ids: ["detail:nom", "detail:prix"] }]);
  });
  it("dit pourquoi un envoi est refusé", () => {
    const sent = follow(model, [], { type: "click", screen: "liste", node: "envoi" });
    expect(follow(model, sent, { type: "error", screen: "liste", node: "champ" }).map((one) => one.ids[0])).toEqual(["submit:envoi", "rule:champ"]);
  });
  it("suit la recherche, et oublie un clic sans effet", () => {
    const typed = follow(model, [], { type: "input", screen: "liste", node: "champ" });
    expect(typed).toEqual([{ screen: "liste", ids: ["search:champ"] }]);
    expect(follow(model, typed, { type: "miss", screen: "liste" })).toEqual([]);
  });
});
