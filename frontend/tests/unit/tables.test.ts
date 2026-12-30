import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allTables, cellText, createdRow, memoryPlace, movedTo, readMemory, rewrite, rewriteActions, rowFor, rowShown, viewOf, writeMemory, type Kept } from "../../src/player/tables";
import type { DataRecord, FigmaAction } from "../../src/player/types";
import { model, plants, screen, table, text } from "./models";

const view = (record: DataRecord, scoped?: Record<string, unknown>) => viewOf(table(), record, plants, scoped)!;
const drawn = { id: "p2", nom: "Cactus", famille: "Soleil", prix: 8.5 };

describe("rowFor", () => {
  it("rend à chaque donnée sa ligne dessinée", () => {
    expect(rowFor(table(), drawn)).toMatchObject({ extra: false, row: { node: "r2" } });
  });
  it("donne à une donnée ajoutée la ligne qui lui ressemble le plus", () => {
    expect(rowFor(table(), { id: "neuf", nom: "Agave", famille: "Soleil", prix: "40" })).toMatchObject({ extra: true, row: { node: "r3" } });
  });
  it("donne à ce que fait le visiteur la ligne prévue pour, si elle existe", () => {
    expect(rowFor(table(), { id: "n", nom: "Lierre", _made: true })).toMatchObject({ extra: true, row: { node: "r4" } });
    const without = { ...table(), rows: table().rows.filter((row) => !row.created) };
    expect(rowFor(without, { id: "n", nom: "Cactus", _made: true })?.row.node).toBe("r2");
    expect(createdRow(without)).toBeUndefined();
    expect(rowFor({ entity: "plantes", rows: [] }, drawn)).toBeNull();
  });
});

describe("viewOf et cellText", () => {
  it("laisse le dessin intact quand rien n’a changé", () => {
    const same = view(drawn);
    expect(same.changes).toEqual([]);
    expect(same.shown.prix).toBe("8,5");
    expect(cellText(same, text("r2b", ""), "Soleil · 8,50 €")).toBe("Soleil · 8,50 €");
  });
  it("récrit les colonnes changées avec le séparateur du dessin", () => {
    const changed = view({ ...drawn, famille: "Désert" });
    expect(cellText(changed, text("r2b", ""), "Soleil | 8,5")).toBe("Désert | 8,5");
    expect(cellText(changed, text("r2a", ""), "Cactus")).toBe("Cactus");
    expect(cellText(changed, text("ailleurs", ""), "Plante de soleil")).toBe("Plante de désert");
  });
  it("ferme ce qui s’ouvre dans une ligne ajoutée, sauf ce qu’on y a ouvert", () => {
    expect(view({ id: "neuf", nom: "Agave", famille: "Soleil", prix: 40 }).scope).toEqual({ "ouvert-3": false });
    expect(view({ id: "neuf", nom: "Agave", famille: "Soleil", prix: 40 }, { "ouvert-3": true }).scope).toEqual({ "ouvert-3": true });
    expect(view(drawn, { "ouvert-2": true }).scope).toEqual({});
  });
  it("montre la ligne créée avec les valeurs du visiteur", () => {
    expect(view({ id: "n", nom: "Menthe", _made: true }).scope).toEqual({ "choix-nom": "Menthe", "voir-ajout": true });
  });
});

describe("rewrite", () => {
  it("ne remplace que des mots entiers, et suit la casse", () => {
    const changes: [string, string][] = [["Rose", "Tulipe"]];
    expect(rewrite("Rose, rose et Roseraie", changes)).toBe("Tulipe, tulipe et Roseraie");
    expect(rewrite("La rose", [["Rose", "Belle de Nuit"]])).toBe("La belle de Nuit");
    expect(rewrite("prix (net)", [["(net)", "brut"]])).toBe("prix brut");
    expect(rewrite("Rose", [])).toBe("Rose");
  });
  it("récrit aussi les interactions, jusque dans les conditions", () => {
    const actions: FigmaAction[] = [
      { kind: "setvar", variable: "v", value: { lit: "Cactus" } },
      { kind: "if", blocks: [{ condition: { fn: "EQUALS", args: [{ var: "v" }, { lit: "Cactus" }] }, actions: [{ kind: "setvar", variable: "w", value: { lit: 3 } }] }] },
    ];
    const result = rewriteActions(actions, [["Cactus", "Agave"]]);
    expect(result[0].value).toEqual({ lit: "Agave" });
    expect(result[1].blocks![0].condition).toEqual({ fn: "EQUALS", args: [{ var: "v" }, { lit: "Agave" }] });
    expect(result[1].blocks![0].actions[0].value).toEqual({ lit: 3 });
    expect(actions[0].value).toEqual({ lit: "Cactus" });
  });
});

describe("rowShown", () => {
  const only = (...on: string[]) => (variable: string) => on.includes(variable);
  it("suit le filtre de la maquette", () => {
    expect(rowShown(table(), view(drawn), only("voir-soleil"))).toBe(true);
    expect(rowShown(table(), view(drawn), only("voir-ombre"))).toBe(false);
  });
  it("range une donnée ajoutée ou changée avec celles de sa famille", () => {
    const moved = view({ ...drawn, famille: "Ombre" });
    expect(rowShown(table(), moved, only("voir-ombre"))).toBe(true);
    expect(rowShown(table(), moved, only("voir-soleil"))).toBe(false);
  });
  it("ne montre une famille inconnue que sans filtre", () => {
    const unknown = view({ id: "x", nom: "Algue", famille: "Eau", prix: 1 });
    expect(rowShown(table(), unknown, only("voir-soleil"))).toBe(false);
    expect(rowShown(table(), unknown, only("voir-soleil", "voir-ombre"))).toBe(true);
  });
  it("montre toujours ce que le visiteur a fait", () => {
    expect(rowShown(table(), view({ id: "n", nom: "Menthe", _made: true }), only())).toBe(true);
  });
});

it("movedTo reprend les valeurs sous les colonnes de l’autre tableau", () => {
  const [from] = table().rows;
  const to = { ...from, node: "t1", values: { plante: "Fougère", etat: "Livrée" } };
  expect(movedTo({ id: "p1", nom: "Fougère royale" }, from, to, "livre_1")).toEqual({ id: "livre_1", plante: "Fougère royale", etat: "Livrée" });
});

it("allTables rassemble les tableaux de tous les écrans", () => {
  const found = allTables(model({ screens: [screen("a", "A", [], { tables: { t: table() } }), screen("b", "B")] }));
  expect(found.map((item) => [item.screen, item.table.entity])).toEqual([["a", "plantes"]]);
});

describe("mémoire d’une visite à l’autre", () => {
  const kept: Kept = { data: { plantes: [drawn] }, fvars: { v: true }, typed: { prenom: "Léa" }, vars: { connecte: true } };
  let store: Record<string, string>;

  beforeEach(() => {
    // Object.keys(localStorage) gives the keys, as in a browser.
    store = {};
    const localStorage = Object.defineProperties(store, {
      getItem: { value: (key: string) => store[key] ?? null, enumerable: false },
      setItem: { value: (key: string, value: string) => { store[key] = value; }, enumerable: false },
      removeItem: { value: (key: string) => { delete store[key]; }, enumerable: false },
    });
    vi.stubGlobal("window", { localStorage });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("se relit, et s’efface", () => {
    writeMemory("protolab:J:1", kept);
    expect(readMemory("protolab:J:1")).toEqual(kept);
    writeMemory("protolab:J:1", null);
    expect(readMemory("protolab:J:1")).toBeNull();
  });
  it("oublie les versions précédentes du même prototype, pas les autres", () => {
    store["protolab:J:ancien"] = "{}";
    store["protolab:Autre:1"] = "{}";
    writeMemory("protolab:J:1", kept);
    expect(Object.keys(store).sort()).toEqual(["protolab:Autre:1", "protolab:J:1"]);
  });
  it("ignore une mémoire abîmée ou refusée", () => {
    store["protolab:J:1"] = "{pas du json";
    expect(readMemory("protolab:J:1")).toBeNull();
    store["protolab:J:1"] = '{"data":null}';
    expect(readMemory("protolab:J:1")).toBeNull();
    vi.stubGlobal("window", { get localStorage() { throw new Error("fenêtre privée"); } });
    expect(readMemory("protolab:J:1")).toBeNull();
    expect(() => writeMemory("protolab:J:1", kept)).not.toThrow();
  });
  it("change de place dès que les données ou les écrans changent", () => {
    expect(memoryPlace(model())).toBe(memoryPlace(model()));
    expect(memoryPlace(model())).toMatch(/^protolab:Jardinerie:/);
    expect(memoryPlace(model({ seed: {} }))).not.toBe(memoryPlace(model()));
    expect(memoryPlace(model({ screens: [screen("autre", "Autre")] }))).not.toBe(memoryPlace(model()));
  });
});
