import { beforeEach, describe, expect, it } from "vitest";
import { holds, namesOf, readFormula, readRule, showResult, typedIn, work, type Names, type World } from "../../src/player/rules";
import type { FieldRule } from "../../src/player/types";
import { box, model, plants, screen, seed, text } from "./models";

const field = (name: string, options?: string[]): FieldRule => ({ entity: null, field: name, required: false, format: options ? "select" : "text", message: "", options });

const home = screen("accueil", "Accueil", [
  box("f-motif", [], { role: "input", input: { box: "f-motif", valueText: null, placeholder: "", label: "Motif *", multiline: false } }),
  box("f-montant", [], { role: "input", input: { box: "f-montant", valueText: null, placeholder: "", label: "Montant", multiline: false } }),
  box("f-mdp", [], { role: "input", input: { box: "f-mdp", valueText: null, placeholder: "", label: "Mot de passe", multiline: false } }),
  box("c-cgv", [text("c-cgv-t", "J’accepte les conditions")], { role: "checkbox" }),
], {
  fields: { "f-motif": field("motif", ["Conseil", "Livraison"]), "f-montant": field("montant"), "f-mdp": field("mot_de_passe") },
  lists: { liste: { entity: "plantes", template: "t", items: [], fields: {}, target: null } },
});

const jardin = model({
  screens: [home, screen("panier", "Mon panier"), screen("merci", "Merci")],
  variables: [
    { name: "connecte", label: "Connecté", type: "bool", options: [], initial: false },
    { name: "quantite", label: "Quantité", type: "number", options: [], initial: 1 },
    { name: "formule", label: "Formule", type: "choice", options: ["Simple", "Complète"], initial: "Simple" },
  ],
  figma_variables: {
    "V:1": { name: "etat/menu_ouvert", type: "BOOLEAN", collection: "c", values: { m: false } },
    "V:2": { name: "couleur/fond", type: "COLOR", collection: "c", values: { m: "#fff" } },
  } as never,
});

let names: Names;
let values: Record<string, unknown>;
const world: World = { valueOf: (subject) => values[subject.key], records: (entity) => (seed as Record<string, { id: string }[]>)[entity] ?? [] };

beforeEach(() => {
  names = namesOf(jardin, home);
  values = { motif: "Livraison", montant: "120", mot_de_passe: "", "c-cgv": false, connecte: false, quantite: 3, formule: "Simple", "V:1": true };
});

const rule = (sentence: string) => {
  const found = readRule(sentence, names);
  expect(found.error, sentence).toBeNull();
  return found.value!;
};
const says = (condition: string) => holds(rule(`Si ${condition}, alors rester`).when!, world);
const worth = (formula: string) => {
  const found = readFormula(formula, names);
  expect(found.error, formula).toBeNull();
  return work(found.value!, world);
};

describe("namesOf", () => {
  it("connaît les champs, cases, variables, données et écrans", () => {
    const found = names.subjects.map((item) => `${item.kind}:${item.label}`);
    expect(found).toEqual(expect.arrayContaining(["typed:Motif", "checked:J’accepte les conditions", "variable:Connecté", "column:Prix", "figma:menu ouvert"]));
    expect(found).not.toContain("figma:fond");
    expect(names.lists).toEqual([{ entity: "plantes", label: "Plantes" }]);
    expect(names.screens.map((item) => item.name)).toEqual(["Mon panier", "Merci"]);
  });
  it("à nom égal, garde le plus proche : le champ de l’écran avant la colonne", () => {
    const columns = { ...plants, fields: [...plants.fields, { name: "motif", label: "Motif", type: "text" }] } as typeof plants;
    const both = namesOf({ ...jardin, entities: [columns] }, home).subjects;
    expect(both.find((item) => item.label === "Motif")?.kind).toBe("typed");
    expect(both.find((item) => item.kind === "column" && item.key === "motif")?.label).toBe("Motif de Plantes");
  });
});

describe("readRule", () => {
  it("lit condition, action et sinon", () => {
    expect(rule("Si le motif est Livraison et le montant > 100, alors aller à Mon panier, sinon afficher « Trop peu »")).toMatchObject({
      when: { is: "all", tests: [{ op: "==", right: { value: "Livraison" } }, { op: ">", right: { value: 100 } }] },
      then: [{ do: "go", screen: "panier" }],
      otherwise: [{ do: "say", text: "Trop peu" }],
    });
  });
  it("lit une règle sans condition, à plusieurs effets", () => {
    expect(rule("quantité = quantité + 1, puis aller à « merci »").then).toMatchObject([
      { do: "set", subject: { key: "quantite" }, value: { is: "work", op: "+" } }, { do: "go", screen: "merci" },
    ]);
    expect(rule("ajouter 2 à la quantité et revenir").then).toMatchObject([{ do: "set", value: { op: "+", right: { value: 2 } } }, { do: "back" }]);
    expect(rule("mettre la formule à Complète").then).toMatchObject([{ do: "set", subject: { key: "formule" }, value: { is: "text", value: "Complète" } }]);
  });
  it("accepte accents, majuscules et ponctuation variés", () => {
    expect(rule("SI LE MOTIF EST livraison, ALLER A MERCI.")).toMatchObject({ then: [{ do: "go", screen: "merci" }] });
  });
  it.each([
    ["Si poids > 3, alors revenir", "« poids » n’est ni un champ, ni une variable, ni une donnée."],
    ["Si le poids > 3, alors revenir", "« poids » n’est ni un champ, ni une variable, ni une donnée."],
    ["Si l’âge > 3, alors revenir", "« âge » n’est ni un champ, ni une variable, ni une donnée."],
    ["Si montant > 3 et de la remise > 2, alors revenir", "« remise » n’est ni un champ, ni une variable, ni une donnée."],
    ["mettre le poids à 3", "« poids » n’est ni une action, ni une variable."],
    ["la remise = 3", "« remise » n’est ni une action, ni une variable."],
    ["Si le", "Il manque la suite."],
    ["Si le > 3, alors revenir", "Il manque la suite."],
    ["Si le motif est Conseil", "Il manque « alors »."],
    ["Si le motif, alors revenir", "Il manque la comparaison : est, n’est pas, contient, >, <…"],
    ["aller à Nulle part", "Quel écran ?"],
    ["afficher « Bonjour", "Il manque « » » à la fin du texte."],
    ["", "Écrivez la règle."],
  ])("signale « %s » sans rien casser", (sentence, error) => {
    const found = readRule(sentence, names);
    expect(found.value).toBeNull();
    expect(found.error).toBe(error);
  });
  it("refuse de cocher une case à la place du visiteur", () => {
    expect(readRule("J’accepte les conditions = oui", names).error).toBe("Une case se coche à la main.");
  });
  it("propose la suite : valeurs du champ, puis écrans", () => {
    expect(readRule("Si le motif est ", names).next.map((item) => item.text.trim())).toEqual(expect.arrayContaining(["Conseil", "Livraison"]));
    expect(readRule("aller à M", names).next.map((item) => item.text.trim())).toEqual(["Mon panier", "Merci"]);
    expect(readRule("", names).next.map((item) => item.text)).toContain("Si ");
  });
});

describe("holds", () => {
  it.each([
    ["le motif est livraison", true], ["le motif n’est pas Livraison", false], ["le motif contient « livr »", true], ["le motif ne contient pas « livr »", false],
    ["le montant est entre 100 et 200", true], ["le montant est au moins 121", false], ["montant ≤ 120", true],
    ["le mot de passe est vide", true], ["le mot de passe est rempli", false], ["J’accepte les conditions est cochée", false], ["connecté", false], ["menu ouvert", true],
    ["le nombre de Plantes > 2", true], ["le total des Prix = 60,5", true],
    ["(le motif est Conseil ou montant > 100) et formule est Simple", true], ["le motif est Conseil ou montant > 100 et formule est Complète", false],
  ])("si %s → %s", (condition, expected) => {
    expect(says(condition)).toBe(expected);
  });
  it("compare des dates écrites autrement", () => {
    values.motif = "Mardi 2 mars 2027";
    expect(says("le motif est après 01/03/2027")).toBe(true);
    expect(says("le motif est avant 2027-03-02")).toBe(false);
  });
  it("ne prétend pas ranger des textes", () => {
    values.montant = "beaucoup";
    expect(says("le montant > 10")).toBe(false);
    expect(says("le montant < 10")).toBe(false);
  });
});

describe("calculs", () => {
  it.each([
    ["quantité × 12 + 5", 41], ["5 + quantité x 12", 41], ["(5 + quantité) fois 2", 16], ["montant divisé par 0", 0], ["-quantité + 1", -2],
    ["0,1 + 0,2", 0.3], ["nombre de Plantes", 3], ["total des Prix", 60.5], ["« N° » + quantité", "N°3"],
  ])("%s = %s", (formula, result) => {
    expect(worth(formula)).toBe(result);
  });
  it("signale un calcul inachevé", () => {
    expect(readFormula("quantité × ", names).value).toBeNull();
    expect(readFormula("quantité 3", names).error).toBe("Suite non comprise.");
  });
  it("écrit le résultat à la française", () => {
    expect(showResult(1234.567).replace(/[\u00a0\u202f]/g, " ")).toBe("1 234,57");
    expect(showResult(true)).toBe("oui");
    expect(showResult(undefined)).toBe("");
  });
});

it("typedIn nomme les champs que regarde une condition", () => {
  expect(typedIn(rule("Si le motif est Conseil ou (montant + quantité > 3 et connecté), alors rester").when)).toEqual(["motif", "montant"]);
  expect(typedIn(null)).toEqual([]);
});
