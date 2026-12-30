import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agree, compareValues, dateOf, digestRecord, dressed, fold, matches, orders, select } from "../../src/player/query";
import type { Query } from "../../src/player/types";
import { box, plants, seed, text } from "./models";

const names = (records: { [key: string]: unknown }[]) => records.map((record) => record.nom);
const nothing = { search: "", chip: null, sort: null };

describe("fold", () => {
  it("retire accents et majuscules sans changer la longueur", () => {
    expect(fold("Où ça, l’Été ?")).toBe("ou ca, l'ete ?");
    for (const said of ["Œuvre ≠ ß", "Prix : 12 €", "ÀÉÎÕÜ"]) expect(fold(said)).toHaveLength(said.length);
  });
  it("ne confond pas « ≠ » et « = »", () => expect(fold("≠")).toBe("≠"));
});

describe("dateOf", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 2, 10, 9, 0)); });
  afterEach(() => { vi.useRealTimers(); });
  const march1 = Date.UTC(2027, 2, 1);

  it.each(["2027-03-01", "01/03/2027", "1/3/27", "1er mars 2027", "Lundi 1 mars 2027", "lun. 1 mars", "2027-03-01T10:00"])("lit « %s »", (said) => {
    expect(dateOf(said)).toBe(march1);
  });
  it("lit les jours proches", () => {
    expect(dateOf("Aujourd’hui")).toBe(Date.UTC(2027, 2, 10));
    expect(dateOf("demain")).toBe(Date.UTC(2027, 2, 11));
    expect(dateOf("avant-hier")).toBe(Date.UTC(2027, 2, 8));
  });
  it("range les heures dans l’ordre", () => {
    expect(dateOf("9h")!).toBeLessThan(dateOf("09:30")!);
    expect(dateOf("9h30")).toBe(dateOf("09:30"));
  });
  it.each(["", "Cactus", "12", "3 pommes", "32 h du matin", null])("ne prend pas « %s » pour une date", (said) => {
    expect(dateOf(said)).toBeNull();
  });
});

describe("compareValues", () => {
  it("compare dates, nombres et textes, chacun à sa façon", () => {
    expect(compareValues("12/01/2027", "02/02/2027")).toBeLessThan(0);
    expect(compareValues("9 €", "10 €")).toBeLessThan(0);
    expect(compareValues("Érable", "Fougère")).toBeLessThan(0);
    expect(compareValues("Salle 2", "Salle 10")).toBeLessThan(0);
    expect(compareValues("été", "ETE")).toBe(0);
  });
});

describe("select", () => {
  const query: Query = { chips: { field: "famille", active: null, options: [] }, sort: { field: "prix", order: "asc" } };
  it("cherche tous les mots, sans accents, mais pas dans l’identifiant", () => {
    expect(matches(seed.plantes[2], "soleil erable")).toBe(true);
    expect(matches(seed.plantes[2], "erable ombre")).toBe(false);
    expect(matches(seed.plantes[2], "p3")).toBe(false);
    expect(matches({ id: "x", nom: "Lierre", _photo: "secret" }, "secret")).toBe(false);
  });
  it("applique la recherche, la puce, puis l’ordre de la maquette", () => {
    expect(names(select(seed.plantes, query, nothing))).toEqual(["Cactus", "Fougère", "Érable"]);
    expect(names(select(seed.plantes, query, { ...nothing, chip: "soleil" }))).toEqual(["Cactus", "Érable"]);
    expect(names(select(seed.plantes, query, { ...nothing, chip: "Soleil", search: "éra" }))).toEqual(["Érable"]);
  });
  it("préfère l’ordre demandé, et ne touche pas aux données", () => {
    expect(names(select(seed.plantes, query, { ...nothing, sort: { field: "arrivee", order: "desc" } }))).toEqual(["Fougère", "Érable", "Cactus"]);
    expect(names(seed.plantes)).toEqual(["Fougère", "Cactus", "Érable"]);
    expect(select(seed.plantes, undefined, nothing)).toBe(seed.plantes);
  });
});

describe("digestRecord", () => {
  const visits = [
    { id: "a", quand: "Mardi 2 mars 2027", heure: "14:00" },
    { id: "b", quand: "Mardi 2 mars 2027", heure: "9:30" },
    { id: "c", quand: "Lundi 5 avril 2027", heure: "8:00" },
  ];
  it("trouve le prochain et le dernier, à l’heure près", () => {
    expect(digestRecord(visits, "next")?.id).toBe("b");
    expect(digestRecord(visits, "last")?.id).toBe("c");
  });
  it("sans date, prend le premier de la liste", () => {
    expect(digestRecord([{ id: "x", nom: "Un" }, ...visits], "last")?.id).toBe("x");
    expect(digestRecord([], "next")).toBeUndefined();
  });
});

it("orders ne propose que des ordres utiles", () => {
  const found = orders(plants, seed.plantes.map((plant) => ({ ...plant, famille: "Soleil" })));
  expect(found.map((item) => item.label)).toEqual([
    "Nom, de A à Z", "Nom, de Z à A", "Prix, croissant", "Prix, décroissant", "Arrivée, du plus tôt au plus tard", "Arrivée, du plus tard au plus tôt",
  ]);
  expect(found[0].value).toBe("nom|asc");
  expect(orders(undefined, seed.plantes)).toEqual([]);
});

describe("agree", () => {
  it.each([
    [" articles trouvés", 1, " article trouvé"], [" article trouvé", 2, " articles trouvés"], [" rendez-vous", 1, " rendez-vous"],
    [" résultats pour vos plantes", 1, " résultat pour vos plantes"], [" avis", 3, " avis"], [" articles", 0, " article"],
  ])("accorde « %s » avec %i", (words, count, shown) => {
    expect(agree(words, count)).toBe(shown);
  });
});

it("dressed prend l’apparence d’une autre puce, pas sa place", () => {
  const plain = box("a", [text("ta", "Ombre", { style: { color: "grey", fontSize: "14px" } })], { style: { left: "10px", border: "1px solid" } });
  const chosen = box("b", [text("tb", "Tous", { style: { color: "white", fontWeight: "700" } })], { style: { left: "90px", background: "green" } });
  const result = dressed(plain, chosen);
  expect(result.style).toEqual({ left: "10px", background: "green" });
  expect(result.children![0]).toMatchObject({ text: "Ombre", style: { color: "white", fontWeight: "700", fontSize: "14px" } });
  expect(plain.style.border).toBe("1px solid");
});
