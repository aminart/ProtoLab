/** Les lignes dessinées une par une dans Figma : une donnée dans chacune. */
import type { ReactNode } from "react";
import { itemPlaces } from "../nodes";
import { select } from "../query";
import { isMade, rowShown, viewOf } from "../tables";
import type { DataRecord, Model, PNode, TableBinding } from "../types";
import { variableValue } from "../variables";
import type { WithActions } from "./actions";
import type { RenderContext } from "./env";

export const noResult = (key: string, theme: Model["theme"]): ReactNode => (
  <div key={key + ":none"} role="status" style={{ color: "#667085", fontSize: 14, fontFamily: theme.font, padding: "16px 0", textAlign: "center", alignSelf: "stretch" }}>Aucun résultat</div>
);

export function tableRows(s: WithActions, renderNode: (node: PNode, ctx: RenderContext) => ReactNode) {
  const { state, entities, editing, asDrawn, emptyData, theme, varState, queries, askedOf, tableRecords } = s;

  /** The rows drawn one by one: a record in each, those that were added after them, as the row they resemble. */
  const drawRows = (node: PNode, table: TableBinding, ctx: RenderContext, key: string): ReactNode[] => {
    const rows = new Map(table.rows.map((row) => [row.node, row]));
    const layers = new Map((node.children ?? []).map((child) => [child.id, child]));
    const asked = askedOf(node.id);
    const records = emptyData ? [] : editing ? state.data[table.entity] ?? [] : select(state.data[table.entity] ?? [], queries[node.id], asked);
    // In an order of its own, what the visitor made is no longer apart.
    const mixed = !editing && Boolean(asked.sort ?? queries[node.id]?.sort);
    const entity = entities.get(table.entity);
    const read = (id: string) => variableValue(id, varState);
    const place = itemPlaces(table.rows.map((row) => layers.get(row.node)).filter((item): item is PNode => Boolean(item)));
    // One row out of two is tinted: the tint stays with the place, not with the record.
    const tints = table.rows.filter((row) => !row.created).map((row) => layers.get(row.node)?.style).map((style) => ({ background: style?.background, backgroundColor: style?.backgroundColor }));
    const striped = !editing && tints.length > 2 && tints.every((tint, index) => JSON.stringify(tint) === JSON.stringify(tints[index % 2])) && JSON.stringify(tints[0]) !== JSON.stringify(tints[1]);
    let position = 0;
    let line = 0;
    const draw = (record: DataRecord): ReactNode => {
      const view = viewOf(table, record, entity, state.scoped[record.id]);
      const layer = view && layers.get(view.row.node);
      if (!view || !layer) return null;
      const shown = rowShown(table, view, read);
      if (!shown && (!editing || asDrawn)) return null;
      const at = place?.(position++);
      const style = { ...layer.style, ...(at ? { left: `${at.left}px`, top: `${at.top}px` } : {}), ...(shown ? {} : { opacity: "0.35" }), ...(striped && !view.row.created ? tints[line++ % 2] : {}) };
      return renderNode({ ...layer, style: Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as PNode["style"], vars: layer.vars ? { ...layer.vars, visible: undefined } : undefined }, { ...ctx, key: view.extra ? `${key}/${record.id}/` : ctx.key, row: view });
    };
    let started = false;
    return (node.children ?? []).map((child): ReactNode[] => {
      const row = rows.get(child.id);
      if (!row) return [renderNode(child, ctx)];
      if (row.created) return editing ? [renderNode(child, ctx)] : mixed ? [] : records.filter(isMade).map(draw);
      if (started) return [];
      started = true;
      if (emptyData) return [<div key={key + ":empty"} style={{ color: "#667085", fontStyle: "italic", fontSize: 14, fontFamily: theme.font, padding: "8px 0" }}>Aucun élément</div>];
      if (!editing && (asked.search.trim() || asked.chip) && !tableRecords(node.id, table).length) return [noResult(key, theme)];
      return records.filter((record) => mixed || !isMade(record)).map(draw);
    });
  };

  return drawRows;
}
