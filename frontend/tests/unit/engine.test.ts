import { describe, expect, it } from "vitest";
import { branchTarget, cloneSeed, coerce, compare, formatValue, parseNumber, validate } from "../../src/player/engine";
import type { Branch, Entity, FieldRule } from "../../src/player/types";

const rule = (extra: Partial<FieldRule> = {}): FieldRule => ({ entity: null, field: "champ", required: false, format: "text", message: "", ...extra });
/** toLocaleString writes narrow no-break spaces. */
const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, " ");

describe("parseNumber", () => {
  it.each([["12", 12], ["1 250,50 €", 1250.5], ["-3.5", -3.5], ["20 %", 20], [",5", 0.5]])("lit « %s »", (said, value) => {
    expect(parseNumber(said)).toBe(value);
  });
  it.each(["", "abc", "12 rue", "1,2,3", "-"])("refuse « %s »", (said) => {
    expect(parseNumber(said)).toBeNull();
  });
});

describe("validate", () => {
  it("laisse passer un champ sans règle, ou facultatif et vide", () => {
    expect(validate("", undefined)).toBeNull();
    expect(validate("   ", rule({ format: "email" }))).toBeNull();
  });
  it("réclame un champ obligatoire, avec son message s’il parle de l’oubli", () => {
    expect(validate(" ", rule({ required: true }))).toBe("Ce champ est obligatoire.");
    expect(validate("", rule({ required: true, message: "Indiquez votre nom." }))).toBe("Indiquez votre nom.");
    expect(validate("", rule({ required: true, message: "Adresse incorrecte." }))).toBe("Ce champ est obligatoire.");
  });
  it("contrôle les nombres et leurs bornes", () => {
    const amount = rule({ format: "number", min: 1, max: 10 });
    expect(validate("deux", amount)).toBe("Saisissez un nombre.");
    expect(validate("0", amount)).toBe("La valeur doit être au moins 1.");
    expect(validate("11", amount)).toBe("La valeur ne peut pas dépasser 10.");
    expect(validate("10", amount)).toBeNull();
  });
  it.each([
    ["email", "lea@exemple", "lea@exemple.fr"],
    ["phone", "zéro six", "06 00 00 00 00"],
    ["date", "demain", "2027-03-01"],
  ] as const)("contrôle le format %s", (format, wrong, right) => {
    expect(validate(wrong, rule({ format }))).not.toBeNull();
    expect(validate(right, rule({ format }))).toBeNull();
  });
  it("contrôle les longueurs, et préfère le message de la règle", () => {
    expect(validate("ab", rule({ min_length: 3 }))).toBe("Saisissez au moins 3 caractères.");
    expect(validate("abcd", rule({ max_length: 3 }))).toBe("Saisissez au plus 3 caractères.");
    expect(validate("ab", rule({ min_length: 3, message: "Trop court." }))).toBe("Trop court.");
  });
});

describe("compare", () => {
  it("compare des nombres, même écrits en français", () => {
    expect(compare("1 200 €", ">", 500)).toBe(true);
    expect(compare(5, "<=", "5")).toBe(true);
    expect(compare("5,0", "==", 5)).toBe(true);
    expect(compare(5, "!=", 5)).toBe(false);
  });
  it("compare des textes sans tenir compte des majuscules", () => {
    expect(compare(" Oui ", "==", "oui")).toBe(true);
    expect(compare("oui", "!=", "non")).toBe(true);
    expect(compare("b", ">", "a")).toBe(false);
  });
  it("sait ce qui est vide", () => {
    for (const nothing of [undefined, null, "", "  "]) expect(compare(nothing, "empty", null)).toBe(true);
    expect(compare(0, "empty", null)).toBe(false);
    expect(compare("x", "not_empty", null)).toBe(true);
  });
});

describe("branchTarget et coerce", () => {
  const branches: Branch[] = [
    { from: "typed", field: "montant", op: ">", value: 0, target: "jamais" },
    { field: "montant", op: ">", value: 500, target: "validation" },
    { field: "montant", op: ">", value: 100, target: "controle" },
  ];
  it("prend le premier cas qui convient, sans les cas posés sur un bouton", () => {
    expect(branchTarget({ montant: 600 }, branches)).toBe("validation");
    expect(branchTarget({ montant: 200 }, branches)).toBe("controle");
    expect(branchTarget({ montant: 50 }, branches)).toBeNull();
    expect(branchTarget({}, undefined)).toBeNull();
  });
  it("garde le texte d’un nombre illisible", () => {
    expect(coerce("12,5", rule({ format: "number" }))).toBe(12.5);
    expect(coerce("douze", rule({ format: "number" }))).toBe("douze");
    expect(coerce("12", rule())).toBe("12");
  });
});

describe("formatValue", () => {
  const entity = { name: "e", label: "E", fields: [
    { name: "prix", label: "Prix", type: "number" }, { name: "places", label: "Places", type: "number" }, { name: "duree", label: "Durée", type: "number", unit: "min" },
    { name: "total", label: "Total", type: "number", unit: "€", decimals: true }, { name: "jour", label: "Jour", type: "date" }, { name: "fait", label: "Fait", type: "boolean" },
  ] } as unknown as Entity;
  it.each([
    [1234.5, "prix", "1 234,5 €"], [1234, "places", "1 234"], [30, "duree", "30 min"], [12, "total", "12,00 €"],
    ["2027-03-02", "jour", "02/03/2027"], ["bientôt", "jour", "bientôt"], [true, "fait", "Oui"], [false, "fait", "Non"], [null, "prix", ""], ["libre", "inconnu", "libre"],
  ])("écrit %s (%s)", (value, field, shown) => {
    expect(plain(formatValue(value, entity, field))).toBe(shown);
  });
});

it("cloneSeed ne partage rien avec le jeu de départ", () => {
  const seed = { a: [{ id: "1", nom: "x" }] };
  const copy = cloneSeed(seed);
  copy.a[0].nom = "y";
  expect(seed.a[0].nom).toBe("x");
});
