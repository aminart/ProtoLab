/** Ce que dit chaque texte : la maquette, ou les données, une variable, la saisie, un calcul. */
import type { PropValue } from "../ReactFrame";
import { formatValue } from "../engine";
import { showValue } from "../nodes";
import { agree } from "../query";
import { readFormula, showResult, work } from "../rules";
import { cellText } from "../tables";
import type { PNode } from "../types";
import { variableValue } from "../variables";
import { layerIndex, norm } from "../variants";
import type { RenderContext } from "./env";
import type { WithRules } from "./rules";

export function screenTexts(s: WithRules) {
  const { model, state, entities, editing, screen, behaviors, currentRecord, chosenRecord, varsFor, digestShown, headerOf, sorterText,
    orderName, aggregate, names, worldOf } = s;

  /** What a text shows now: data, variable, or what was typed; else the text of the mockup. */
  const textOf = (node: PNode, ctx: RenderContext): string => {
    let text = node.text ?? "";
    if (node.vars?.text) {
      const value = variableValue(node.vars.text, varsFor(ctx));
      if (value !== null && value !== undefined) text = showValue(value);
    }
    if (ctx.row && !node.vars?.text && !behaviors.bindings?.[node.id]) return cellText(ctx.row, node, text);
    const listField = ctx.record?.fields[node.id];
    const binding = behaviors.bindings?.[node.id];
    if (headerOf.has(node.id)) {
      const { list, field } = headerOf.get(node.id)!;
      const sort = state.asked[`${screen.id}:${list}`]?.sort;
      return sort?.field === field ? `${text} ${sort.order === "asc" ? "↑" : "↓"}` : text;
    }
    const sorter = sorterText.get(node.id);
    if (sorter) {
      const order = orderName(sorter.list);
      return !order ? text : text.includes(":") ? `${text.split(":")[0].trimEnd()} : ${order}` : sorter.alone ? `${text} : ${order}` : order;
    }
    if (ctx.record && listField) return formatValue(ctx.record.record[listField], entities.get(ctx.record.entity), listField);
    if (binding?.entity === "saisie") {
      // {{nom}}: what was typed in the field « nom », else the text of the mockup.
      let typed = state.typed[binding.field]?.trim() || null;
      if (typed && /^\d{4}-\d{2}-\d{2}$/.test(typed)) typed = new Date(`${typed}T12:00`).toLocaleDateString("fr-FR");
      if (typed && binding.first) typed = typed.split(/\s+/)[0];
      return typed === null ? text : binding.part && text.includes(binding.part) ? text.replace(binding.part, () => typed!) : typed;
    }
    if (binding?.entity === "calcul") {
      const formula = editing ? null : readFormula(binding.formula ?? "", names()).value;
      if (!formula) return text;
      // Until something is typed or chosen, the text of the mockup.
      let known = false;
      const world = worldOf(ctx.record ?? ctx.row);
      const value = work(formula, { records: (entity) => { known = true; return world.records(entity); }, valueOf: (subject) => { const found = world.valueOf(subject); if (found !== "" && found !== undefined && found !== null) known = true; return found; } });
      if (!known) return text;
      return binding.part && text.includes(binding.part) ? text.replace(binding.part, () => showResult(value)) : showResult(value);
    }
    if (binding?.digest) {
      const shown = digestShown.get(binding.digest);
      if (!shown) return text;
      const entity = entities.get(binding.entity);
      if (!binding.part) return formatValue(shown[binding.field], entity, binding.field);
      return [{ field: binding.field, part: binding.part }, ...(binding.parts ?? [])].reduce((whole, item) => whole.replace(item.part, () => formatValue(shown[item.field], entity, item.field)), text);
    }
    if (binding?.live && editing) return text;
    if (binding?.aggregate) {
      const shown = aggregate(binding);
      if (!binding.part || !text.includes(binding.part)) return shown;
      const whole = text.replace(binding.part, () => shown);
      // « 2 articles », « 1 article ».
      if (binding.aggregate !== "count" || shown === binding.part) return whole;
      const [before, count, words] = [text.slice(0, text.indexOf(binding.part)), shown, text.slice(text.indexOf(binding.part) + binding.part.length)];
      return `${before}${count}${agree(words, Number(count.replace(/\s/g, "")) || 0)}`;
    }
    const record = binding?.chosen ? chosenRecord(binding.entity) : binding ? currentRecord(binding.entity) : undefined;
    if (!binding || !record) return text;
    const shown = formatValue(record[binding.field], entities.get(binding.entity), binding.field);
    if (!binding.part || !text.includes(binding.part)) return shown;
    return [{ field: binding.field, part: binding.part }, ...(binding.parts ?? [])].reduce((whole, item) => whole.replace(item.part, () => formatValue(record[item.field], entities.get(binding.entity), item.field)), text);
  };

  /** The properties of the React component that draws a layer: from the link with Figma, or its own. */
  const reactProps = (node: PNode, props: Record<string, string>, ctx: RenderContext): Record<string, PropValue> => {
    if (!node.react?.link) return node.react?.props ?? {};
    const values: Record<string, PropValue> = {};
    let layers: Map<string, PNode> | null = null;
    for (const [name, rule] of Object.entries(model.react?.links[node.react.link]?.props ?? {})) {
      if (rule.from === "fixed") values[name] = rule.value;
      else if (rule.from === "text") {
        layers ??= layerIndex(node);
        const layer = layers.get(rule.layer);
        if (layer) values[name] = textOf(layer, ctx);
      } else {
        const own = Object.entries(props).find(([key]) => norm(key) === norm(rule.prop))?.[1];
        const value = own === undefined ? undefined : Object.entries(rule.values).find(([key]) => norm(key) === norm(own))?.[1];
        if (value !== undefined) values[name] = value;
      }
    }
    return values;
  };

  return { ...s, textOf, reactProps };
}

export type WithTexts = ReturnType<typeof screenTexts>;
