/**
 * Les règles écrites en français : « Si le motif est Suivi et le montant > 100, alors aller à Confirmation,
 * sinon total = quantité × 12 ». Lues ici, dans l'app comme dans le prototype : rien d'autre à traduire.
 * Un nom inconnu ou une phrase inachevée ne casse rien : la règle est signalée, et ignorée à l'essai.
 */
import { compareValues, dateOf, fold } from "./query";
import type { DataRecord, Model, PNode, Screen } from "./types";

/** What a rule can speak of. */
export interface Subject {
  kind: "typed" | "checked" | "variable" | "figma" | "column";
  key: string;
  entity?: string;
  label: string;
  also: string[];
  options: string[];
}

export interface Names {
  subjects: Subject[];
  lists: { entity: string; label: string }[];
  screens: { id: string; name: string }[];
}

export type Value =
  | { is: "number"; value: number }
  | { is: "text"; value: string }
  | { is: "subject"; subject: Subject }
  | { is: "count"; entity: string }
  | { is: "sum"; entity: string; field: string }
  | { is: "sign"; of: Value }
  | { is: "work"; op: "+" | "-" | "×" | "/"; left: Value; right: Value };

type Op = "==" | "!=" | ">" | ">=" | "<" | "<=" | "empty" | "full" | "has" | "hasnot" | "between" | "yes";
export type Test = { is: "all" | "any"; tests: Test[] } | { is: "test"; op: Op; left: Value; right?: Value; to?: Value };

export type Effect =
  | { do: "go"; screen: string }
  | { do: "back" }
  | { do: "stay" }
  | { do: "say"; text: string }
  | { do: "set"; subject: Subject; value: Value };

export interface Rule { when: Test | null; then: Effect[]; otherwise: Effect[] }
export interface Suggestion { text: string; from: number }
export interface Reading<T> { value: T | null; error: string | null; next: Suggestion[] }

const plainLabel = (text: string) => text.replace(/\s*[*:]\s*$/, "").replace(/\s+/g, " ").trim();

function walk(node: PNode | null | undefined, visit: (node: PNode) => void): void {
  if (!node) return;
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function drawnText(node: PNode): string {
  const texts: string[] = [];
  walk(node, (item) => { if (item.type === "text" && item.text) texts.push(item.text); });
  return plainLabel(texts.join(" ") || node.name);
}

/** The names a rule of this screen understands, the nearest first. */
export function namesOf(model: Model, screen: Screen): Names {
  const subjects: Subject[] = [];
  const taken = new Set<string>();
  const add = (subject: Omit<Subject, "also">, ...also: string[]) => {
    const names = [subject.label, ...also].map(plainLabel).filter((name) => name && !taken.has(fold(name)));
    if (!names.length || subjects.some((item) => item.kind === subject.kind && item.key === subject.key && item.entity === subject.entity)) return;
    names.forEach((name) => taken.add(fold(name)));
    subjects.push({ ...subject, label: names[0], also: names.slice(1) });
  };
  walk(screen.root, (node) => {
    const rule = screen.behaviors.fields?.[node.id];
    if (node.role === "input" && rule?.field) add({ kind: "typed", key: rule.field, label: node.input?.label || rule.field.replace(/_/g, " "), options: rule.options ?? [] }, rule.field.replace(/_/g, " "));
    if (node.role === "checkbox") add({ kind: "checked", key: node.id, label: drawnText(node), options: [] });
  });
  for (const item of model.variables ?? []) add({ kind: "variable", key: item.name, label: item.label || item.name, options: item.type === "bool" ? ["oui", "non"] : item.options }, item.name);
  for (const item of model.typed_fields ?? []) add({ kind: "typed", key: item.name, label: item.label, options: [] }, `${item.label} de ${item.screen}`, item.name.replace(/_/g, " "));
  for (const entity of model.entities) {
    if (entity.name === "saisie") continue;
    for (const field of entity.fields) {
      const values = [...new Set((model.seed[entity.name] ?? []).map((record) => String(record[field.name] ?? "")).filter((value) => value && value.length <= 40))];
      add({ kind: "column", key: field.name, entity: entity.name, label: field.label, options: values.slice(0, 30) }, `${field.label} de ${entity.label}`);
    }
  }
  for (const [id, item] of Object.entries(model.figma_variables ?? {})) {
    if (item.type === "COLOR") continue;
    const values = item.type === "BOOLEAN" ? ["oui", "non"] : [...new Set(Object.values(item.values).filter((value) => typeof value === "string"))] as string[];
    add({ kind: "figma", key: id, label: item.name.split("/").pop()!.replace(/[-_]/g, " "), options: values }, item.name);
  }
  const held = new Set(model.screens.flatMap((item) => [...Object.values(item.behaviors.lists ?? {}), ...Object.values(item.behaviors.tables ?? {})].map((list) => list.entity)));
  return {
    subjects,
    lists: model.entities.filter((entity) => held.has(entity.name)).map((entity) => ({ entity: entity.name, label: entity.label })),
    screens: model.screens.filter((item) => item.id !== screen.id).map((item) => ({ id: item.id, name: item.name })),
  };
}

const COMPARE: [Op, string[]][] = [
  ["full", ["n'est pas vide", "n'est pas décochée", "est remplie", "est rempli", "est renseignée", "est renseigné", "est cochée", "est coché"]],
  ["empty", ["est vide", "n'est pas remplie", "n'est pas rempli", "n'est pas cochée", "n'est pas coché", "est décochée", "est décoché"]],
  ["hasnot", ["ne contient pas"]],
  ["has", ["contient"]],
  ["between", ["est comprise entre", "est compris entre", "est entre"]],
  [">=", ["est supérieure ou égale à", "est supérieur ou égal à", "est au moins", "est d'au moins", "a au moins", "≥", ">="]],
  ["<=", ["est inférieure ou égale à", "est inférieur ou égal à", "est au plus", "est d'au plus", "a au plus", "≤", "<="]],
  ["!=", ["n'est pas égale à", "n'est pas égal à", "est différente de", "est différent de", "n'est pas", "ne vaut pas", "≠", "!=", "<>"]],
  [">", ["est supérieure à", "est supérieur à", "est plus grande que", "est plus grand que", "est plus de", "est après", "dépasse", ">"]],
  ["<", ["est inférieure à", "est inférieur à", "est plus petite que", "est plus petit que", "est moins de", "est avant", "<"]],
  ["==", ["est égale à", "est égal à", "est", "sont", "vaut", "==", "="]],
];
const ARTICLES = ["les ", "le ", "la ", "l'", "des ", "du ", "de la ", "de l'", "votre ", "vos ", "mon ", "ma ", "mes ", "une ", "un "];
const COMPARE_HINTS = ["est ", "n’est pas ", "contient ", "est vide", "> ", "< "];
const EFFECT_HINTS = ["aller à ", "afficher « "];

class Unread extends Error {}

/** Reads one sentence, from left to right. The farthest place reached says what is wrong, and what could follow. */
class Reader {
  at = 0;
  far = { at: -1, message: "", next: [] as string[] };
  hints: { at: number; options: string[] }[] = [];
  folded: string;

  constructor(private text: string, private names: Names) {
    this.folded = fold(text);
  }

  blank(): void {
    while (this.folded[this.at] === " ") this.at++;
  }

  over(): boolean {
    this.blank();
    return this.at >= this.text.length;
  }

  fail(message: string, next: string[] = [], at = this.at): never {
    if (at > this.far.at) this.far = { at, message, next };
    else if (at === this.far.at) this.far.next.push(...next);
    throw new Unread(message);
  }

  /** One of these words, not the beginning of a longer one. */
  eat(...options: string[]): string | null {
    this.blank();
    const found = options.map((option) => [option, fold(option)]).sort((a, b) => b[1].length - a[1].length).find(([, wanted]) =>
      this.folded.startsWith(wanted, this.at) && !(/[\p{L}\p{N}]$/u.test(wanted) && /[\p{L}\p{N}]/u.test(this.folded[this.at + wanted.length] ?? "")));
    if (!found) return null;
    this.at += found[1].length;
    return found[0];
  }

  attempt<T>(read: () => T): T | null {
    const start = this.at;
    try {
      return read();
    } catch (error) {
      if (!(error instanceof Unread)) throw error;
      this.at = start;
      return null;
    }
  }

  quoted(): string | null {
    this.blank();
    const open = this.text[this.at];
    const close = { "«": "»", "“": "”", '"': '"' }[open];
    if (!close) return null;
    const end = this.text.indexOf(close, this.at + 1);
    if (end < 0) this.fail(`Il manque « ${close} » à la fin du texte.`, [], this.text.length);
    const found = this.text.slice(this.at + 1, end).trim();
    this.at = end + 1;
    return found;
  }

  /** One of the names, with or without its article: « le motif ». */
  named<T>(items: T[], labels: (item: T) => string[]): T | null {
    this.blank();
    const start = this.at;
    const all = items.flatMap((item) => labels(item).map((label) => ({ item, label })));
    const read = () => {
      const label = this.eat(...all.map((entry) => entry.label));
      return label === null ? null : all.find((entry) => entry.label === label)!.item;
    };
    const found = read();
    if (found) return found;
    for (const article of ARTICLES) {
      if (!this.folded.startsWith(article, start)) continue;
      this.at = start + article.length;
      const named = read();
      if (named) return named;
    }
    this.at = start;
    return null;
  }

  /** The word that is not understood, for the message: « poids » in « le poids ». Null when only an article is there. */
  word(): string | null {
    this.blank();
    const article = [...ARTICLES].sort((a, b) => b.length - a.length).find((item) => `${this.folded.slice(this.at)} `.startsWith(item));
    const found = this.text.slice(this.at + (article?.length ?? 0)).match(/^\s*([^\s,;()=]+)/)?.[1];
    return found && (!article || /[\p{L}\p{N}]/u.test(found)) ? found : null;
  }

  subject(): Subject | null {
    return this.named(this.names.subjects, (item) => [item.label, ...item.also]);
  }

  /** « nombre de Rendez-vous », « total des Montants » */
  counted(): Value | null {
    if (this.eat("le nombre de", "le nombre d'", "nombre de", "nombre d'")) {
      const list = this.named(this.names.lists, (item) => [item.label]);
      if (!list) this.fail("De quelle liste ?", this.names.lists.map((item) => `${item.label} `));
      return { is: "count", entity: list.entity };
    }
    if (this.eat("le total de", "le total des", "le total du", "total de", "total des", "total du", "la somme de", "la somme des", "la somme du", "somme de", "somme des", "somme du")) {
      const column = this.named(this.names.subjects.filter((item) => item.kind === "column"), (item) => [item.label, ...item.also, `${item.label}s`]);
      if (!column) this.fail("Le total de quelle donnée ?", this.names.subjects.filter((item) => item.kind === "column").map((item) => `${item.label} `));
      return { is: "sum", entity: column.entity!, field: column.key };
    }
    return null;
  }

  factor(): Value {
    this.blank();
    const start = this.at;
    const text = this.quoted();
    if (text !== null) return { is: "text", value: text };
    if (this.eat("(")) {
      const inside = this.expression();
      if (!this.eat(")")) this.fail("Il manque une parenthèse « ) ».", [") "]);
      return inside;
    }
    const day = this.folded.slice(this.at).match(/^\d{1,2}\/\d{1,2}\/\d{2,4}|^\d{4}-\d{2}-\d{2}/);
    if (day) {
      this.at += day[0].length;
      return { is: "text", value: day[0] };
    }
    const number = this.folded.slice(this.at).match(/^\d+(?: \d{3})*(?:[.,]\d+)?/);
    if (number) {
      this.at += number[0].length;
      this.eat("€", "%", "euros", "euro");
      return { is: "number", value: Number(number[0].replace(/ /g, "").replace(",", ".")) };
    }
    if (this.folded[this.at] === "-") {
      this.at++;
      return { is: "sign", of: this.factor() };
    }
    // « Nombre de places » can be the name of a field, « Total » that of a variable.
    const counted = this.attempt(() => this.counted());
    if (counted) return counted;
    const subject = this.subject();
    if (subject) return { is: "subject", subject };
    this.counted();
    this.at = start;
    const word = this.word();
    return this.fail(word ? `« ${word} » n’est ni un champ, ni une variable, ni une donnée.` : "Il manque la suite.",
      [...this.names.subjects.map((item) => `${item.label} `), ...this.names.lists.map((item) => `nombre de ${item.label} `)]);
  }

  term(): Value {
    let left = this.factor();
    for (;;) {
      const op = this.eat("×", "*", "x", "fois", "multiplié par", "/", "÷", "divisé par");
      if (!op) return left;
      left = { is: "work", op: ["/", "÷", "divisé par"].includes(op) ? "/" : "×", left, right: this.factor() };
    }
  }

  expression(): Value {
    let left = this.term();
    for (;;) {
      const op = this.eat("+", "plus", "-", "−", "moins");
      if (!op) return left;
      left = { is: "work", op: op === "+" || op === "plus" ? "+" : "-", left, right: this.term() };
    }
  }

  ends(): boolean {
    this.blank();
    return this.at >= this.text.length || /^([,;)]|(et|ou|alors|sinon|puis)(?![\p{L}\p{N}]))/u.test(this.folded.slice(this.at));
  }

  /** What one compares to, or gives: a known value, a calculation, else the words as they are. */
  given(options: string[]): Value {
    this.blank();
    const start = this.at;
    this.hints.push({ at: start, options });
    if (this.over()) this.fail("Il manque la valeur.", options);
    const known = this.eat(...options);
    if (known !== null) {
      if (this.ends()) return { is: "text", value: known };
      this.at = start;
    }
    const worked = this.attempt(() => {
      const value = this.expression();
      if (!this.ends()) this.fail("Calcul incomplet.");
      return value;
    });
    if (worked) return worked;
    // Begun as a calculation: its own error says more than « a text ».
    if (/^[\d(]|[×*÷+]/.test(this.text.slice(start).split(/[,;]/)[0]) && !/^[\d\s.,]*\p{L}[^×*÷+]*$/u.test(this.text.slice(start).split(/[,;]/)[0])) throw new Unread();
    let end = this.at;
    while (end < this.text.length) {
      this.at = end;
      if (/^([,;)]|\s+(et|ou|alors|sinon|puis)(?![\p{L}\p{N}]))/u.test(this.folded.slice(end))) break;
      end++;
    }
    this.at = end;
    const value = this.text.slice(start, end).trim();
    if (!value) this.fail("Il manque la valeur.", options, start);
    return { is: "text", value };
  }

  test(): Test {
    this.blank();
    if (this.folded[this.at] === "(") {
      const grouped = this.attempt(() => {
        this.eat("(");
        const inside = this.any();
        if (!this.eat(")")) this.fail("Il manque une parenthèse « ) ».", [") "]);
        return inside;
      });
      if (grouped) return grouped;
    }
    const left = this.expression();
    const options = left.is === "subject" ? left.subject.options : [];
    const word = this.eat(...COMPARE.flatMap(([, words]) => words));
    const op = COMPARE.find(([, words]) => words.includes(word ?? ""))?.[0];
    if (!op) {
      // « Si connecté, alors… »
      const box = left.is === "subject" && (left.subject.kind === "checked" || options.join() === "oui,non");
      if (box && this.ends() && !this.over()) return { is: "test", op: "yes", left };
      return this.fail("Il manque la comparaison : est, n’est pas, contient, >, <…", box ? ["est cochée", ...COMPARE_HINTS] : COMPARE_HINTS);
    }
    if (op === "empty" || op === "full") return { is: "test", op, left };
    if (op === "between") {
      const right = this.expression();
      if (!this.eat("et")) this.fail("Entre quoi et quoi ?", ["et "]);
      return { is: "test", op, left, right, to: this.expression() };
    }
    return { is: "test", op, left, right: this.given(options) };
  }

  all(): Test {
    const tests = [this.test()];
    while (this.eat("et")) {
      this.eat("que", "si");
      tests.push(this.test());
    }
    return tests.length > 1 ? { is: "all", tests } : tests[0];
  }

  any(): Test {
    const tests = [this.all()];
    while (this.eat("ou")) {
      this.eat("que", "si");
      tests.push(this.all());
    }
    return tests.length > 1 ? { is: "any", tests } : tests[0];
  }

  target(): Subject {
    const subject = this.subject();
    if (!subject) {
      const word = this.word();
      this.fail(word ? `« ${word} » n’est ni une action, ni une variable.` : "Il manque ce qu’il faut faire.", [...EFFECT_HINTS, "revenir", ...this.names.subjects.filter((item) => item.kind !== "checked").map((item) => `${item.label} = `)]);
    }
    if (subject!.kind === "checked") this.fail("Une case se coche à la main.");
    return subject!;
  }

  effect(): Effect {
    if (this.eat("aller à la", "aller à l'", "aller à", "aller au", "aller aux", "aller sur", "aller vers", "ouvrir", "afficher l'écran", "montrer l'écran")) {
      this.eat("l'écran");
      const start = this.at;
      const quoted = this.quoted();
      const screen = quoted === null ? this.named(this.names.screens, (item) => [item.name]) : this.names.screens.find((item) => fold(item.name) === fold(quoted));
      if (!screen) this.fail("Quel écran ?", this.names.screens.map((item) => item.name), start);
      return { do: "go", screen: screen!.id };
    }
    if (this.eat("afficher le message", "afficher", "dire", "montrer")) {
      this.blank();
      if (this.over()) this.fail("Quel message ?", ["« "]);
      const text = this.quoted() ?? this.given([]);
      return { do: "say", text: typeof text === "string" ? text : text.is === "text" ? text.value : this.fail("Mettez le message entre « ».", ["« "]) };
    }
    if (this.eat("revenir en arrière", "revenir")) return { do: "back" };
    if (this.eat("rester sur l'écran", "rester", "ne rien faire")) return { do: "stay" };
    const more = this.eat("ajouter", "retirer", "enlever");
    if (more) {
      const amount = this.expression();
      if (!this.eat("à la", "à l'", "à", "au", "de la", "de l'", "de", "du")) this.fail("À quoi ?", ["à "]);
      const subject = this.target();
      return { do: "set", subject, value: { is: "work", op: more === "ajouter" ? "+" : "-", left: { is: "subject", subject }, right: amount } };
    }
    const put = this.eat("mettre");
    const subject = this.target();
    if (!this.eat(...(put ? ["à", "="] : ["=", "devient", "passe à", "vaut", "prend la valeur"]))) this.fail(`Que devient « ${subject.label} » ?`, [put ? "à " : "= "]);
    return { do: "set", subject, value: this.given(subject.options) };
  }

  effects(): Effect[] {
    const found = [this.effect()];
    for (;;) {
      const start = this.at;
      const comma = this.eat(",", ";");
      const joined = this.eat("et puis", "puis", "et");
      if (!comma && !joined) return found;
      this.blank();
      if (/^sinon(?!\p{L})/u.test(this.folded.slice(this.at)) || (comma && !joined && this.over())) {
        this.at = start;
        return found;
      }
      found.push(this.effect());
    }
  }

  rule(): Rule {
    if (this.over()) this.fail("Écrivez la règle.", ["Si ", ...EFFECT_HINTS]);
    const when = this.eat("si") ? this.any() : null;
    if (when) {
      const comma = this.eat(",", ":");
      if (!this.eat("alors") && !comma) this.fail(this.over() ? "Il manque « alors »." : "Suite non comprise. Mettez la valeur entre « » si elle contient « et » ou « ou ».", [", alors ", "et ", "ou "]);
      this.eat(",");
    }
    const then = this.effects();
    this.eat(",", ";", ".");
    const otherwise = this.eat("sinon") ? (this.eat(","), this.effects()) : [];
    this.eat(",", ";", ".");
    if (!this.over()) this.fail("Suite non comprise.", [], this.at);
    if (!otherwise.length) this.hints.push({ at: this.at, options: when ? [" et ", ", sinon "] : [" et "] });
    return { when, then, otherwise };
  }

  /** What could come next, at the end of what is written. */
  next(read: boolean): Suggestion[] {
    const words = (from: number, text: string) => (/[\p{L}\p{N}»]$/u.test(this.text.slice(0, from)) && /^[\p{L}«]/u.test(text) ? ` ${text}` : text);
    const places = [...this.hints.map((hint) => ({ at: hint.at, options: hint.options })), ...(read ? [] : [{ at: this.far.at, options: this.far.next }])];
    const found: Suggestion[] = [];
    for (const { at, options } of places) {
      const from = Math.max(0, at);
      const begun = this.folded.slice(from).trimStart();
      for (const text of options) {
        const wanted = fold(text).trimStart();
        if (wanted.trimEnd() !== begun.trimEnd() && wanted.startsWith(begun) && !found.some((item) => item.text === words(from, text))) found.push({ text: words(from, text), from });
      }
      // A value half written: finish it first.
      if (begun.trim() && found.length) break;
    }
    return found;
  }
}

function read<T>(text: string, names: Names, how: (reader: Reader) => T): Reading<T> {
  const reader = new Reader(text, names);
  try {
    const value = how(reader);
    return { value, error: null, next: reader.next(true) };
  } catch (error) {
    if (!(error instanceof Unread)) throw error;
    return { value: null, error: reader.far.message || "Phrase non comprise.", next: reader.next(false) };
  }
}

export const readRule = (text: string, names: Names): Reading<Rule> => read(text, names, (reader) => reader.rule());

/** « quantité × prix + 5 » */
export const readFormula = (text: string, names: Names): Reading<Value> => read(text, names, (reader) => {
  const value = reader.expression();
  if (!reader.over()) reader.fail("Suite non comprise.", ["+ ", "- ", "× ", "/ "]);
  reader.hints.push({ at: reader.at, options: [" + ", " - ", " × ", " / "] });
  return value;
});

// --- At the click -------------------------------------------------------------------------------------

export interface World {
  valueOf: (subject: Subject) => unknown;
  records: (entity: string) => DataRecord[];
}

/** « 30 min », « 12,50 € »: the number it says. */
function numberOf(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const found = String(value ?? "").replace(/[\u00a0\u202f]/g, " ").trim().match(/^[^\d-]{0,2}(-?\d+(?: \d{3})*(?:[.,]\d+)?)\s*([€$£%]|[a-zA-Z]{1,6}\.?)?$/);
  return found ? Number(found[1].replace(/ /g, "").replace(",", ".")) : null;
}

const said = (value: unknown): string => (typeof value === "boolean" ? (value ? "oui" : "non") : String(value ?? "").trim());

export function work(value: Value, world: World): unknown {
  switch (value.is) {
    case "number": case "text": return value.value;
    case "subject": return world.valueOf(value.subject);
    case "count": return world.records(value.entity).length;
    case "sum": return round(world.records(value.entity).reduce((sum, record) => sum + (numberOf(record[value.field]) ?? 0), 0));
    case "sign": return -(numberOf(work(value.of, world)) ?? 0);
    case "work": {
      const [left, right] = [work(value.left, world), work(value.right, world)];
      const [a, b] = [numberOf(left), numberOf(right)];
      if (value.op === "+" && ((a === null && said(left)) || (b === null && said(right)))) return `${said(left)}${said(right)}`;
      const [x, y] = [a ?? 0, b ?? 0];
      return round(value.op === "+" ? x + y : value.op === "-" ? x - y : value.op === "×" ? x * y : y ? x / y : 0);
    }
  }
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export function holds(test: Test, world: World): boolean {
  if (test.is !== "test") return test.is === "all" ? test.tests.every((item) => holds(item, world)) : test.tests.some((item) => holds(item, world));
  const left = work(test.left, world);
  if (test.op === "yes") return fold(said(left)) === "oui" || fold(said(left)) === "true";
  if (test.op === "empty" || test.op === "full") {
    const empty = !said(left) || left === false || (test.left.is === "count" && left === 0);
    return test.op === "empty" ? empty : !empty;
  }
  const right = test.right ? work(test.right, world) : "";
  const order = (a: unknown, b: unknown): number | null => {
    const [x, y] = [numberOf(a), numberOf(b)];
    if (x !== null && y !== null) return x - y;
    return dateOf(a) !== null && dateOf(b) !== null ? compareValues(a, b) : null;
  };
  const same = order(left, right) === 0 || fold(said(left)) === fold(said(right)) || (typeof left === "boolean" && fold(said(right)) === (left ? "vrai" : "faux"));
  switch (test.op) {
    case "==": return same;
    case "!=": return !same;
    case "has": return fold(said(left)).includes(fold(said(right)));
    case "hasnot": return !fold(said(left)).includes(fold(said(right)));
    case "between": {
      const [low, high] = [order(left, right), order(left, work(test.to!, world))];
      return low !== null && high !== null && low >= 0 && high <= 0;
    }
  }
  const way = order(left, right);
  if (way === null) return false;
  return test.op === ">" ? way > 0 : test.op === ">=" ? way >= 0 : test.op === "<" ? way < 0 : way <= 0;
}

export function showResult(value: unknown): string {
  return typeof value === "number" ? value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : said(value);
}

/** The fields a condition looks at. */
export function typedIn(test: Test | null): string[] {
  if (!test) return [];
  if (test.is !== "test") return [...new Set(test.tests.flatMap(typedIn))];
  const keys = (value?: Value): string[] => !value ? [] : value.is === "subject" ? (value.subject.kind === "typed" ? [value.subject.key] : []) : value.is === "work" ? [...keys(value.left), ...keys(value.right)] : value.is === "sign" ? keys(value.of) : [];
  return [...new Set([test.left, test.right, test.to].flatMap(keys))];
}
