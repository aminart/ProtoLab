/** Ce qu'un texte peut afficher : tout, et d'abord ce qui a des chances de lui convenir. */
import type { Entity, Model, Screen } from "../../player/types";
import { wiredTargets } from "./describe";

export interface Choice { value: string; label: string; group: string }

/** Beyond this, the list is shortened. */
export const FEW = 12;
const KEPT = 6;

export function choicesOf(entities: Entity[], typed: NonNullable<Model["typed_fields"]>): Choice[] {
  return [
    ...typed.map((field) => ({ value: `field|saisie|${field.name}`, label: `${field.label}${field.screen ? ` (${field.screen})` : ""}`, group: "Ce qui a été saisi dans le champ…" })),
    ...entities.flatMap((item) => [
      ...item.fields.map((field) => ({ value: `field|${item.name}|${field.name}`, label: `${field.label} de l’élément choisi`, group: item.label })),
      { value: `count|${item.name}`, label: `Nombre de « ${item.label} »`, group: item.label },
      ...item.fields.filter((field) => field.type === "number").map((field) => ({ value: `sum|${item.name}|${field.name}`, label: `Total de ${field.label}`, group: item.label })),
    ]),
  ];
}

/** The few choices that suit this text: its value is among the data, or the data are on this screen. */
export function likelyChoices(all: Choice[], model: Model, screen: Screen, text: string, current: string): Choice[] {
  if (all.length <= FEW) return all;
  const here = new Set([
    ...Object.values(screen.behaviors.lists ?? {}).map((list) => list.entity),
    ...Object.values(screen.behaviors.tables ?? {}).map((table) => table.entity),
    ...Object.values(screen.behaviors.bindings ?? {}).map((binding) => binding.entity),
  ]);
  const before = new Set(model.screens.filter((item) => wiredTargets(item).has(screen.id)).map((item) => item.name));
  const screens = new Map((model.typed_fields ?? []).map((field) => [field.name, field.screen]));
  const number = text.match(/\d+/)?.[0];
  const score = ({ value }: Choice): number => {
    if (value === current) return 100;
    const [kind, entity, field] = value.split("|");
    if (entity === "saisie") return before.has(screens.get(field) ?? "") ? 2 : 0;
    const records = model.seed[entity] ?? [];
    const near = here.has(entity) ? 1 : 0;
    if (kind === "count") return number !== undefined && Number(number) === records.length ? 3 + near : 0;
    if (kind === "sum") return 0;
    const values = records.map((record) => String(record[field] ?? "").trim()).filter((item) => item.length > 1);
    if (values.includes(text.trim())) return 6 + near;
    return values.some((item) => item.length > 3 && text.includes(item)) ? 4 + near : near;
  };
  const best = all.map((choice) => ({ choice, points: score(choice) })).filter((item) => item.points > 0).sort((a, b) => b.points - a.points).slice(0, KEPT).map((item) => item.choice);
  // In the order of the whole list, so that the groups stay together.
  return all.filter((choice) => best.includes(choice));
}

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const searchChoices = (all: Choice[], query: string): Choice[] => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return all.filter((choice) => words.every((word) => plain(`${choice.label} ${choice.group}`).includes(word)));
};

export function grouped(choices: Choice[]): [string, Choice[]][] {
  const groups = new Map<string, Choice[]>();
  for (const choice of choices) groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
  return [...groups];
}
