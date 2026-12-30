/** Les lignes dessinées une par une dans Figma (backend/drawn_tables.py) et la mémoire du prototype, sans React. */
import { formatValue, parseNumber } from "./engine";
import type { DataRecord, Entity, Expr, FigmaAction, Model, PNode, TableBinding, TableRow } from "./types";

/** How one record is drawn: the row of the mockup it takes, and what differs from the drawing. */
export interface RowView {
  entity: string;
  record: DataRecord;
  row: TableRow;
  /** Added, or made by the visitor: the row is that of another record. */
  extra: boolean;
  /** What is drawn → what the record says. */
  changes: [string, string][];
  shown: Record<string, string>;
  /** The Figma variables as this row sees them. */
  scope: Record<string, unknown>;
}

type Read = (variable: string) => unknown;

const drawnRows = (table: TableBinding): TableRow[] => table.rows.filter((row) => !row.created);
export const createdRow = (table: TableBinding): TableRow | undefined => table.rows.find((row) => row.created);
export const isMade = (record: DataRecord): boolean => Boolean(record._made);

/** The row of the mockup a record takes: its own, else the one with the most values in common. */
export function rowFor(table: TableBinding, record: DataRecord): { row: TableRow; extra: boolean } | null {
  const rows = drawnRows(table);
  const made = isMade(record) ? createdRow(table) : undefined;
  if (made) return { row: made, extra: true };
  const own = rows.find((row) => row.record === record.id);
  if (own) return { row: own, extra: false };
  const common = (row: TableRow) => Object.entries(row.values).filter(([name, value]) => String(record[name] ?? "") === value).length;
  const best = rows.reduce<TableRow | null>((found, row) => (!found || common(row) > common(found) ? row : found), null);
  return best && { row: best, extra: true };
}

const same = (drawn: string, value: string) => drawn === value || (parseNumber(drawn) !== null && parseNumber(drawn) === parseNumber(value));

export function viewOf(table: TableBinding, record: DataRecord, entity: Entity | undefined, scoped: Record<string, unknown> | undefined): RowView | null {
  const found = rowFor(table, record);
  if (!found) return null;
  const { row, extra } = found;
  const shown: Record<string, string> = {};
  const changes: [string, string][] = [];
  for (const [name, drawn] of Object.entries(row.values)) {
    const value = record[name] === undefined ? drawn : formatValue(record[name], entity, name);
    shown[name] = same(drawn, value) ? drawn : value;
    if (shown[name] !== drawn && drawn.length > 1) changes.push([drawn, value]);
  }
  // The longest first: « Dr Paul Girard » before « Girard ».
  changes.sort((a, b) => b[0].length - a[0].length);
  const scope: Record<string, unknown> = extra ? { ...Object.fromEntries(row.inner.map((id) => [id, false])), ...scoped } : {};
  for (const [name, variable] of Object.entries(row.created ?? {})) scope[variable] = shown[name];
  if (row.created && row.visible) scope[row.visible] = true;
  return { entity: table.entity, record, row, extra, changes, shown, scope };
}

/** A text of the mockup, with what the record says instead of what was drawn. */
export function rewrite(text: string, changes: [string, string][]): string {
  if (!changes.length || !text) return text;
  const escaped = changes.map(([drawn]) => drawn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})(?![\\p{L}\\p{N}])`, "giu"), (match) => {
    const value = changes.find(([drawn]) => drawn.toLowerCase() === match.toLowerCase())?.[1] ?? match;
    // « Consultation de pneumologie », from « Pneumologie ».
    const lower = match[0] === match[0].toLowerCase() && match[0] !== match[0].toUpperCase();
    return lower && !/^\p{Lu}\S*\s+\p{Lu}/u.test(value) ? value.charAt(0).toLowerCase() + value.slice(1) : value;
  });
}

export function cellText(view: RowView, node: PNode, drawn: string): string {
  const columns = view.row.cells[node.id];
  if (!view.changes.length) return drawn;
  if (!columns) return rewrite(drawn, view.changes);
  if (columns.every((name) => view.shown[name] === view.row.values[name])) return drawn;
  // Its own separator, « · » or « | ».
  const separator = drawn.match(/\s+[·•|]\s+/)?.[0] ?? " · ";
  return columns.map((name) => view.shown[name]).filter(Boolean).join(separator);
}

/** The interactions of the row, speaking of the record: « praticien = Dr Morel » becomes the one clicked. */
export function rewriteActions(actions: FigmaAction[], changes: [string, string][]): FigmaAction[] {
  if (!changes.length) return actions;
  const value = (expr: Expr | null | undefined): Expr | null | undefined =>
    !expr ? expr : "lit" in expr ? (typeof expr.lit === "string" ? { lit: rewrite(expr.lit, changes) } : expr) : "args" in expr ? { ...expr, args: expr.args.map((item) => value(item)!) } : expr;
  return actions.map((action) => ({
    ...action,
    ...(action.value ? { value: value(action.value)! } : {}),
    ...(action.blocks ? { blocks: action.blocks.map((block) => ({ condition: value(block.condition) ?? null, actions: rewriteActions(block.actions, changes) })) } : {}),
  }));
}

/** Whether a row shows now. In a filtered list (« Pneumologie »), a record goes with the rows of its kind. */
export function rowShown(table: TableBinding, view: RowView, read: Read): boolean {
  if (view.row.created) return true;
  const rows = drawnRows(table);
  const on = (variable: string | null) => !variable || Boolean(read(variable));
  const kinds = Object.keys(view.row.values).filter((name) => {
    const groups = new Map<string, Set<string | null>>();
    for (const row of rows) groups.set(row.values[name], (groups.get(row.values[name]) ?? new Set()).add(row.visible));
    return groups.size > 1 && groups.size < rows.length && new Set(rows.map((row) => row.visible)).size > 1 && [...groups.values()].every((found) => found.size === 1);
  });
  const changed = kinds.some((name) => view.shown[name] !== view.row.values[name]);
  if (!view.extra && !changed) return on(view.row.visible);
  if (!kinds.length) return !view.extra ? on(view.row.visible) : true;
  const alike = rows.find((row) => kinds.every((name) => row.values[name].toLowerCase() === view.shown[name].toLowerCase()));
  return alike ? on(alike.visible) : rows.every((row) => on(row.visible));
}

export function allTables(model: Model): { screen: string; table: TableBinding }[] {
  return model.screens.flatMap((screen) => Object.values(screen.behaviors.tables ?? {}).map((table) => ({ screen: screen.id, table })));
}

/** The record that moves to another table (« Terminés ou annulés »), as its row there is drawn. */
export function movedTo(record: DataRecord, from: TableRow, to: TableRow, id: string): DataRecord {
  const moved: DataRecord = { id };
  for (const [name, drawn] of Object.entries(to.values)) {
    const source = Object.keys(from.values).find((key) => from.values[key] === drawn);
    moved[name] = source ? record[source] ?? drawn : drawn;
  }
  return moved;
}

// --- Memory from one visit to the next ---------------------------------------------------------------

export interface Kept {
  data: Record<string, DataRecord[]>;
  fvars: Record<string, unknown>;
  typed: Record<string, string>;
  vars: Record<string, unknown>;
}

/** Where this prototype keeps its data on the device: another place as soon as its screens or data change. */
export function memoryPlace(model: Model): string {
  const said = JSON.stringify([model.seed, model.start, model.lasting ?? [], model.screens.map((screen) => [screen.id, Object.keys(screen.behaviors.tables ?? {}), Object.keys(screen.behaviors.lists ?? {})])]);
  let hash = 5381;
  for (let index = 0; index < said.length; index++) hash = ((hash * 33) ^ said.charCodeAt(index)) >>> 0;
  return `protolab:${model.project}:${hash.toString(36)}`;
}

export function readMemory(place: string): Kept | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(place) ?? "null") as Kept | null;
    return kept && typeof kept.data === "object" && kept.data ? { data: kept.data, fvars: kept.fvars ?? {}, typed: kept.typed ?? {}, vars: kept.vars ?? {} } : null;
  } catch {
    return null;
  }
}

export function writeMemory(place: string, kept: Kept | null): void {
  try {
    // What an earlier version of this prototype had kept is of no use any more.
    const own = place.slice(0, place.lastIndexOf(":") + 1);
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(own) && key !== place) window.localStorage.removeItem(key);
    if (kept) window.localStorage.setItem(place, JSON.stringify(kept));
    else window.localStorage.removeItem(place);
  } catch {
    // A private window, or no room left: the prototype works all the same, without memory.
  }
}
