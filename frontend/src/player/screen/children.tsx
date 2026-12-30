/** Ce que contient un calque : ses enfants, les éléments d’une liste ou les lignes d’un tableau. */
import type { ReactNode } from "react";
import { itemPlaces } from "../nodes";
import type { ListBinding, PNode } from "../types";
import type { WithActions } from "./actions";
import type { RenderContext } from "./env";
import { noResult, tableRows } from "./rows";

/** `childCtx`: that of the children; `ctx`: that of the layer itself. */
export function layerChildren(s: WithActions, renderNode: (node: PNode, ctx: RenderContext) => ReactNode) {
  const { editing, loading, nodesById, failing, behaviors, values, theme, queries, askedOf, tableRecords, listRecords } = s;
  const drawRows = tableRows(s, renderNode);

  return (node: PNode, key: string, ctx: RenderContext, childCtx: RenderContext, list: ListBinding | undefined): { children: ReactNode[]; grown: number } => {
    const table = !ctx.record && !ctx.row ? behaviors.tables?.[node.id] : undefined;
    let children: ReactNode[];
    // How much longer than drawn the layer became.
    let grown = 0;
    if (table && !loading) {
      children = drawRows(node, table, childCtx, key);
    } else if (list) {
      const template = node.children?.find((child) => child.id === list.template);
      const records = listRecords(list);
      children = [];
      for (const child of node.children ?? []) {
        if (child.id === list.template && template && (loading || failing)) {
          if (failing) {
            children.push(
              <div key={key + ":failed"} role="alert" style={{ color: theme.danger, fontSize: 14, fontFamily: theme.font, padding: "8px 0" }}>
                Impossible de charger les données. Réessayez plus tard.
              </div>,
            );
          } else {
            for (let index = 0; index < 3; index++) children.push(renderNode(template, { ...childCtx, key: `${key}/skeleton${index}/` }));
          }
        } else if (child.id === list.template && template) {
          const asked = queries[node.id] ? askedOf(node.id) : null;
          if (!records.length && (asked?.search.trim() || asked?.chip || (list.search && String(values[list.search] ?? "").trim()))) children.push(noResult(key, theme));
          else if (!records.length) {
            children.push(
              <div key={key + ":empty"} style={{ color: "#667085", fontStyle: "italic", fontSize: 14, fontFamily: theme.font, padding: "8px 0" }}>
                Aucun élément
              </div>,
            );
          }
          const vertical = (node.style.flexDirection ?? "column") !== "row";
          const place = itemPlaces(list.items.map((id) => nodesById.get(id)?.node).filter((item): item is PNode => Boolean(item)));
          records.forEach((record, index) => {
            const drag = list.sortable && !editing ? { list: node.id, index, vertical, last: index === records.length - 1 } : undefined;
            const at = place?.(index);
            children.push(renderNode(at ? { ...template, style: { ...template.style, left: `${at.left}px`, top: `${at.top}px` } } : template, { ...childCtx, key: `${key}/${record.id}/`, record: { entity: list.entity, record, fields: list.fields, target: list.target, isRoot: true, swaps: list.swaps, originals: list.originals, photo: list.photo, drag } }));
          });
        } else if (!list.items.includes(child.id)) {
          children.push(renderNode(child, childCtx));
        }
      }
    } else {
      // Without auto layout, a list longer than drawn pushes down what is under it.
      const pushes = editing || ctx.record ? [] : (node.children ?? []).flatMap((child) => {
        const inner = behaviors.lists?.[child.id];
        const drawn = behaviors.tables?.[child.id];
        const items = inner?.items ?? drawn?.rows.map((row) => row.node) ?? [];
        const place = items.length && child.style.position === "absolute" ? itemPlaces(items.map((id) => nodesById.get(id)?.node).filter((item): item is PNode => Boolean(item))) : null;
        const more = place ? (inner ? listRecords(inner).length : tableRecords(child.id, drawn!).length) - items.length : 0;
        const by = more > 0 ? place!(items.length + more - 1).top - place!(items.length - 1).top : 0;
        return by > 0 ? [{ from: parseFloat(String(child.style.top)) + parseFloat(String(child.style.height)) - 2, by }] : [];
      });
      const pushed = (child: PNode) => pushes.reduce((sum, push) => sum + (child.style.position === "absolute" && !child.dock && !child.fixed && parseFloat(String(child.style.top)) >= push.from ? push.by : 0), 0);
      children = (node.children ?? []).map((child) => {
        const by = pushes.length ? pushed(child) : 0;
        return renderNode(by ? { ...child, style: { ...child.style, top: `${parseFloat(String(child.style.top)) + by}px` } } : child, childCtx);
      });
      grown = pushes.reduce((sum, push) => sum + push.by, 0);
    }
    return { children, grown };
  };
}
