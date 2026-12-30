/** Chercher, filtrer, trier et dater ce que montrent les listes, sans React. */
import { parseNumber } from "./engine";
import type { DataRecord, Digest, Entity, PNode, Query } from "./types";

/** Without accents nor capitals, letter for letter: the places in the text stay the same. */
export const fold = (text: string): string => [...text].map((char) => {
  if (/[’‘`´]/.test(char)) return "'";
  if (/\s/.test(char)) return " ";
  // « ≠ » must not become « = ».
  if (!/\p{L}/u.test(char)) return char;
  const bare = char.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return bare.length === char.length ? bare : char;
}).join("");

const MONTHS = ["janv", "fevr", "mars", "avr", "mai", "juin", "juil", "aout", "sept", "oct", "nov", "dec"];
const DAY = 86400000;

/** « Lundi 4 janvier 2027 », « 04/01/2027 », « demain », « 09:30 »: a number that goes up with time. Null: not a date. */
export function dateOf(value: unknown): number | null {
  const text = fold(String(value ?? "")).replace(/[. ]+/g, " ").trim();
  const near = { "avant-hier": -2, hier: -1, "aujourd'hui": 0, demain: 1, "apres-demain": 2 }[text];
  const today = () => { const now = new Date(); return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()); };
  if (near !== undefined) return today() + near * DAY;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]);
  const figures = text.match(/^(\d{1,2})[/ -](\d{1,2})[/ -](\d{4}|\d{2})$/);
  if (figures) return Date.UTC(+figures[3] + (figures[3].length === 2 ? 2000 : 0), +figures[2] - 1, +figures[1]);
  const words = text.match(/^(?:(?:lun|mar|mer|jeu|ven|sam|dim)\w* )?(\d{1,2})(?:er)? ([a-z]+)(?: (\d{4}))?$/);
  if (words) {
    const month = MONTHS.findIndex((name) => words[2].startsWith(name) || (words[2].length >= 3 && name.startsWith(words[2])));
    return month < 0 ? null : Date.UTC(words[3] ? +words[3] : new Date().getFullYear(), month, +words[1]);
  }
  const time = text.match(/^(\d{1,2}) ?[:h] ?(\d{2})?$/);
  return time && +time[1] < 25 ? (+time[1] * 60 + +(time[2] ?? 0)) * 60000 : null;
}

const isTime = (value: unknown) => /^\d{1,2} ?[:h] ?(\d{2})?$/.test(String(value ?? "").trim());

/** When a record takes place: its day and its time. */
function momentOf(record: DataRecord): number | null {
  const values = Object.entries(record).filter(([name]) => name !== "id").map(([, value]) => value);
  const day = values.find((value) => typeof value === "string" && !isTime(value) && dateOf(value) !== null);
  const time = values.find((value) => typeof value === "string" && isTime(value));
  return day === undefined ? null : dateOf(day)! + (time === undefined ? 0 : dateOf(time)!);
}

/** The record of « Prochain rendez-vous » or of « Dernière commande ». Without a date, the first one of the list. */
export function digestRecord(records: DataRecord[], which: Digest["which"]): DataRecord | undefined {
  const dated = records.map((record) => ({ record, at: momentOf(record) }));
  if (dated.some((item) => item.at === null)) return records[0];
  return dated.reduce<(typeof dated)[number] | undefined>((best, item) => (!best || (which === "next" ? item.at! < best.at! : item.at! > best.at!) ? item : best), undefined)?.record;
}

const byText = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

export function compareValues(a: unknown, b: unknown): number {
  const [x, y] = [dateOf(a), dateOf(b)];
  if (x !== null && y !== null) return x - y;
  const number = (value: unknown) => (typeof value === "number" ? value : parseNumber(String(value ?? "")));
  const [m, n] = [number(a), number(b)];
  if (m !== null && n !== null) return m - n;
  return byText.compare(String(a ?? ""), String(b ?? ""));
}

/** Every word asked for is somewhere in the record: « dr cardio » finds « Dr Morel · Cardiologie ». */
export function matches(record: DataRecord, asked: string): boolean {
  const said = fold(Object.entries(record).filter(([name]) => name !== "id" && !name.startsWith("_")).map(([, value]) => String(value ?? "")).join(" "));
  return fold(asked).split(" ").filter(Boolean).every((word) => said.includes(word));
}

export interface Asked { search: string; chip: string | null | undefined; sort: { field: string; order: "asc" | "desc" } | null }

export function select(records: DataRecord[], query: Query | undefined, asked: Asked): DataRecord[] {
  let found = asked.search.trim() ? records.filter((record) => matches(record, asked.search)) : records;
  const field = query?.chips?.field;
  if (field && asked.chip) found = found.filter((record) => fold(String(record[field] ?? "")) === fold(asked.chip!));
  const sort = asked.sort ?? query?.sort;
  if (sort) {
    const way = sort.order === "desc" ? -1 : 1;
    found = [...found].sort((a, b) => way * compareValues(a[sort.field], b[sort.field]));
  }
  return found;
}

/** The orders worth offering: by date, by amount, by name; neither by a long text nor by what is the same everywhere. */
export function orders(entity: Entity | undefined, records: DataRecord[]): { value: string; label: string }[] {
  return (entity?.fields ?? []).flatMap((field) => {
    const values = records.map((record) => record[field.name]).filter((value) => value !== undefined && value !== "");
    if (new Set(values.map(String)).size < 2 || values.reduce<number>((sum, value) => sum + String(value).length, 0) / values.length > 36) return [];
    const dated = values.every((value) => dateOf(value) !== null);
    const counted = values.every((value) => typeof value === "number" || parseNumber(String(value)) !== null);
    const [up, down] = dated ? ["du plus tôt au plus tard", "du plus tard au plus tôt"] : counted ? ["croissant", "décroissant"] : ["de A à Z", "de Z à A"];
    return [{ value: `${field.name}|asc`, label: `${field.label}, ${up}` }, { value: `${field.name}|desc`, label: `${field.label}, ${down}` }];
  });
}

const INVARIABLE = /(s|x|z)$/i;
const ALWAYS_S = /^(rendez-vous|avis|mois|colis|repas|cours|devis|temps|fois|poids|prix|choix|accès|succès|bus|pays|relais)$/i;
const JOINS = /^(à|a|de|du|des|d'.*|en|pour|par|sur|dans|au|aux|avec|sans|et|ou|·|-|\/)$/i;

/** « 1 article trouvé », « 2 articles trouvés ». */
export function agree(text: string, count: number): string {
  let stopped = false;
  return text.replace(/[^\s]+/gu, (word) => {
    const bare = word.replace(/[^\p{L}\p{N}'’-]+$/u, "");
    if (stopped || JOINS.test(bare)) { stopped = true; return word; }
    if (!bare || ALWAYS_S.test(bare) || !/^\p{L}/u.test(bare)) return word;
    const rest = word.slice(bare.length);
    if (count > 1) return INVARIABLE.test(bare) ? word : `${bare}s${rest}`;
    return /s$/i.test(bare) && !/ss$/i.test(bare) ? `${bare.slice(0, -1)}${rest}` : word;
  });
}

const LOOK = ["background", "backgroundColor", "border", "borderTop", "borderBottom", "boxShadow", "color", "fontWeight", "opacity"];

/** An element with the look of another one: the chosen chip takes that of the chip drawn chosen. */
export function dressed(node: PNode, as: PNode): PNode {
  const style = { ...node.style };
  for (const name of LOOK) {
    if (as.style[name] === undefined) delete style[name];
    else style[name] = as.style[name];
  }
  return { ...node, style, children: node.children?.map((child, index) => {
    const model = as.children?.[index]?.type === child.type ? as.children[index] : as.children?.find((item) => item.type === child.type);
    return model ? dressed(child, model) : child;
  }) };
}
