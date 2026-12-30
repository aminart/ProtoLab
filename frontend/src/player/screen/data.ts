/** Les données que montre un écran : listes, tableaux, recherche, puces, ordre, variables. */
import { compare, formatValue, parseNumber } from "../engine";
import { walkNodes } from "../nodes";
import { type Asked, digestRecord, orders, select } from "../query";
import type { PlayerState } from "../state";
import { rowShown, viewOf } from "../tables";
import type { Condition, DataRecord, ListBinding, PNode, TableBinding, TextBinding } from "../types";
import { variableValue } from "../variables";
import type { Base } from "./base";
import type { RenderContext } from "./env";

export function screenData(s: Base) {
  const { model, state, setState, entities, tables, lasting, editing, profile, screen, nodesById, settingOf, filterNodes, emptyData,
    fieldValue, behaviors, values, currentRecord, reactionsOf } = s;

  // The detail of a record that was added: neither cancelled nor hidden like the row it is drawn from.
  const screenScope: Record<string, unknown> = {};
  if (!editing) for (const entity of new Set(Object.values(screen.behaviors.bindings ?? {}).filter((binding) => binding.chosen).map((binding) => binding.entity))) {
    const table = tables.find((item) => item.table.entity === entity)?.table;
    const record = table && (state.data[entity] ?? []).find((item) => item.id === state.current[entity]);
    if (!table || !record || table.rows.some((row) => row.record === record.id)) continue;
    for (const item of tables) for (const row of item.table.rows) if (row.visible && !row.created && lasting.has(row.visible)) screenScope[row.visible] = item.table.entity === entity;
  }
  const varState = { model, fvars: { ...state.fvars, ...screenScope }, modes: state.modes };
  const varsFor = (ctx: RenderContext) => (ctx.row ? { ...varState, fvars: { ...varState.fvars, ...ctx.row.scope } } : varState);

  /** The records that still stand: neither cancelled nor hidden for good. */
  const standing = (entity: string): DataRecord[] => {
    if (emptyData) return [];
    const records = state.data[entity] ?? [];
    const table = tables.find((item) => item.table.entity === entity)?.table;
    if (!table) return records;
    return records.filter((record) => {
      const own = table.rows.find((row) => row.record === record.id);
      return !own?.visible || !lasting.has(own.visible) || Boolean(variableValue(own.visible, { model, fvars: state.fvars, modes: state.modes }));
    });
  };
  const digests = editing ? {} : screen.behaviors.digests ?? {};
  const digestShown = new Map(Object.entries(digests).map(([id, digest]) => [id, digestRecord(standing(digest.entity), digest.which)]));
  /** A card drawn for a record goes away without one, and lets the card drawn for that take its place. */
  const digestSays = (id: string): boolean | null => {
    if (digestShown.has(id)) return Boolean(digestShown.get(id));
    const other = Object.entries(digests).find(([, digest]) => digest.instead === id);
    return other ? !digestShown.get(other[0]) : null;
  };

  const queries = editing ? {} : screen.behaviors.queries ?? {};
  const chipOf = new Map(Object.entries(queries).flatMap(([list, query]) => (query.chips?.options ?? []).map((option) => [option.node, { list, chips: query.chips!, value: option.value }] as const)));
  const headerOf = new Map(Object.entries(queries).flatMap(([list, query]) => Object.entries(query.headers ?? {}).map(([node, field]) => [node, { list, field }] as const)));
  const sorterOf = new Map(Object.entries(queries).flatMap(([list, query]) => (query.sorter ? [[query.sorter, list] as const] : [])));
  const sorterText = new Map([...sorterOf].flatMap(([id, list]) => {
    const texts: PNode[] = [];
    walkNodes(nodesById.get(id)?.node, (node) => { if (node.type === "text" && node.text?.trim()) texts.push(node); });
    return texts.length ? [[texts[texts.length - 1].id, { list, alone: texts.length === 1 }] as const] : [];
  }));
  const entityOf = (list: string): string => screen.behaviors.tables?.[list]?.entity ?? screen.behaviors.lists?.[list]?.entity ?? "";
  /** The chip in force: the one clicked, else the one drawn chosen, if the list drawn is really what it says. */
  const chipNow = (list: string): { node: string | null; value: string | null } => {
    const chips = queries[list]?.chips;
    if (!chips) return { node: null, value: null };
    const chosen = state.asked[`${screen.id}:${list}`]?.chip;
    if (chosen !== undefined) return { node: chips.options.find((option) => option.value === chosen)?.node ?? null, value: chosen };
    const value = chips.options.find((option) => option.node === chips.active)?.value ?? null;
    const drawn = model.seed[entityOf(list)] ?? [];
    return { node: chips.active, value: value && drawn.every((record) => compare(record[chips.field], "==", value)) ? value : null };
  };
  const askedOf = (list: string): Asked => ({
    search: queries[list]?.search ? fieldValue(queries[list].search!, state.forms[screen.id] ?? {}, state.typed) : "",
    chip: chipNow(list).value,
    sort: state.asked[`${screen.id}:${list}`]?.sort ?? null,
  });
  const ask = (list: string, change: PlayerState["asked"][string]) =>
    setState((current) => ({ ...current, asked: { ...current.asked, [`${screen.id}:${list}`]: { ...current.asked[`${screen.id}:${list}`], ...change } } }));
  const orderName = (list: string): string | null => {
    const sort = state.asked[`${screen.id}:${list}`]?.sort;
    const entity = entityOf(list);
    return sort ? orders(entities.get(entity), state.data[entity] ?? []).find((item) => item.value === `${sort.field}|${sort.order}`)?.label ?? null : null;
  };
  /** The rows of a table that show now. */
  const tableRecords = (list: string, table: TableBinding): DataRecord[] => {
    if (emptyData) return [];
    const read = (id: string) => variableValue(id, varState);
    return select(state.data[table.entity] ?? [], queries[list], askedOf(list)).filter((record) => {
      const view = viewOf(table, record, entities.get(table.entity), state.scoped[record.id]);
      return view && rowShown(table, view, read);
    });
  };

  /** Hidden by a Figma variable (« visible » bound to a variable that is false). */
  const hiddenByVariable = (node: PNode, ctx: RenderContext): boolean => digestSays(node.id) !== null ? !digestSays(node.id) : Boolean(node.vars?.visible && !variableValue(node.vars.visible, varsFor(ctx)));

  const isClickable = (node: PNode, ctx: RenderContext): boolean =>
    Boolean(behaviors.actions?.[node.id] || behaviors.rules?.[node.id] || chipOf.has(node.id) || headerOf.has(node.id) || node.nav || reactionsOf(node, "click").length || node.role === "checkbox" || node.role === "upload" || filterNodes.has(node.id) || (node.change?.click && node.component) || (settingOf(node)?.click && node.component) || (ctx.record?.isRoot && ctx.record.target));

  const visible = (condition: Condition | undefined, ctx: RenderContext): boolean => {
    if (!condition) return true;
    if (condition.profiles?.length && !(profile && condition.profiles.includes(profile))) return false;
    if (condition.count && condition.op && !editing && !compare((state.data[condition.count] ?? []).length, condition.op, condition.value)) return false;
    // A condition on a variable that no longer exists is ignored (the element stays visible).
    if (condition.variable && condition.op && condition.variable in state.vars && !compare(state.vars[condition.variable] as never, condition.op, condition.value)) return false;
    if (condition.entity && condition.field && condition.op) {
      const record = ctx.record?.entity === condition.entity ? ctx.record.record : currentRecord(condition.entity);
      if (!compare(record?.[condition.field], condition.op, condition.value)) return false;
    }
    return true;
  };

  /** The records a list shows: searched, filtered, sorted — or none in the "empty" scenario. */
  const listRecords = (list: ListBinding): DataRecord[] => {
    if (emptyData) return [];
    let records = state.data[list.entity] ?? [];
    const query = list.search ? String(values[list.search] ?? "").trim() : "";
    if (query) {
      const wanted = query.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      records = records.filter((record) =>
        Object.entries(record).some(([key, value]) => key !== "id" && String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(wanted)),
      );
    }
    for (const filter of list.filters ?? []) {
      if (values[filter.node]) records = records.filter((record) => compare(record[filter.field], filter.op, filter.value));
    }
    if (list.sort) {
      const { field, order } = list.sort;
      records = [...records].sort((a, b) => {
        const x = a[field];
        const y = b[field];
        const result = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), "fr", { numeric: true });
        return order === "desc" ? -result : result;
      });
    }
    const id = Object.entries(behaviors.lists ?? {}).find(([, item]) => item === list)?.[0];
    return id && queries[id] ? select(records, queries[id], askedOf(id)) : records;
  };

  const aggregate = (binding: TextBinding): string => {
    const table = binding.shown ? behaviors.tables?.[binding.shown] : undefined;
    const list = binding.shown ? behaviors.lists?.[binding.shown] : undefined;
    let records = emptyData ? [] : table ? tableRecords(binding.shown!, table) : list ? listRecords(list) : tables.some((item) => item.table.entity === binding.entity) ? standing(binding.entity) : state.data[binding.entity] ?? [];
    if (binding.where) records = records.filter((record) => compare(record[binding.where!.field], binding.where!.op, binding.where!.value));
    const pieces = (record: DataRecord) => (binding.times ? Number(record[binding.times]) || 1 : 1);
    if (binding.aggregate === "count") return records.reduce((sum, record) => sum + pieces(record), 0).toLocaleString("fr-FR");
    const total = records.reduce((sum, record) => sum + pieces(record) * (typeof record[binding.field] === "number" ? (record[binding.field] as number) : parseNumber(String(record[binding.field] ?? "")) ?? 0), 0);
    return formatValue(Math.round((total + (records.length ? binding.extra ?? 0 : 0)) * 100) / 100, entities.get(binding.entity), binding.field);
  };

  return { ...s, varState, varsFor, standing, digests, digestShown, digestSays, queries, chipOf, headerOf, sorterOf, sorterText, entityOf, chipNow, askedOf, ask, orderName, tableRecords, hiddenByVariable, isClickable, visible, listRecords, aggregate };
}

export type WithData = ReturnType<typeof screenData>;
