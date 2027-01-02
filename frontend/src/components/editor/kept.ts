/** Ce qu'un clic retient pour les écrans suivants (une variable Figma), et les textes qui le montrent. */
import { rewrite, viewOf } from "../../player/tables";
import type { FigmaAction, Model, PNode, Screen } from "../../player/types";
import { findNode, walk } from "./describe";

export interface KeptValue { variable: string; label: string; value: string }
/** A screen with the elements concerned: the first one is shown when it is opened. */
export interface Place { screen: string; name: string; node: string; count: number }

/** « visite/date-debut » → « Date debut ». */
export function variableLabel(model: Model, id: string): string {
  const name = (model.figma_variables?.[id]?.name ?? "").split("/").pop()!.replace(/[-_]+/g, " ").trim();
  return name ? name[0].toUpperCase() + name.slice(1) : "Valeur";
}

const initial = (model: Model, id: string): unknown => {
  const variable = model.figma_variables?.[id];
  const mode = variable && model.figma_collections?.[variable.collection]?.default;
  return variable && (mode && mode in variable.values ? variable.values[mode] : Object.values(variable.values)[0]);
};

/** The variables a layer changes, in each interaction. « Se connecter », which puts everything back as at the start, keeps nothing. */
function sets(model: Model, node: PNode, clicks: boolean, deep: boolean): FigmaAction[] {
  return (node.reactions ?? []).filter((reaction) => !clicks || reaction.trigger === "click").flatMap((reaction) => {
    const read = (actions: FigmaAction[]): FigmaAction[] => actions.flatMap((action) =>
      action.kind === "setvar" && action.variable ? [action] : deep && action.kind === "if" ? (action.blocks ?? []).flatMap((block) => read(block.actions)) : []);
    const found = read(reaction.actions);
    const restarts = found.length >= 4 && found.every((action) => action.value && "lit" in action.value && action.value.lit === initial(model, action.variable!));
    return restarts ? [] : found;
  });
}

/** What a click on this element keeps: texts and numbers, not what opens or closes something. */
export function keptBy(model: Model, screen: Screen, node: PNode): KeptValue[] {
  // In a row whose data were changed, what is kept follows the data.
  const row = Object.values(screen.behaviors.tables ?? {}).flatMap((table) => {
    const drawn = table.rows.find((item) => item.record && holds(screen, item.node, node.id));
    const record = drawn && (model.seed[table.entity] ?? []).find((item) => item.id === drawn.record);
    return record ? [viewOf(table, record, model.entities.find((item) => item.name === table.entity), undefined)] : [];
  }).find(Boolean);
  const kept = new Map<string, KeptValue>();
  for (const { variable, value } of sets(model, node, true, false)) {
    if (!value || !("lit" in value) || (typeof value.lit !== "string" && typeof value.lit !== "number")) continue;
    kept.set(variable!, { variable: variable!, label: variableLabel(model, variable!), value: typeof value.lit === "string" ? rewrite(value.lit, row?.changes ?? []) : String(value.lit).replace(".", ",") });
  }
  return [...kept.values()];
}

function holds(screen: Screen, around: string, id: string): boolean {
  let found = false;
  walk(screen.root, (node) => {
    if (node.id === around) walk(node, (inner) => { found ||= inner.id === id; });
  });
  return found;
}

function places(model: Model, wanted: (node: PNode, screen: Screen) => boolean): Place[] {
  return model.screens.flatMap((screen) => {
    const nodes: string[] = [];
    walk(screen.root, (node) => { if (wanted(node, screen)) nodes.push(node.id); });
    return nodes.length ? [{ screen: screen.id, name: screen.name, node: nodes[0], count: nodes.length }] : [];
  });
}

/** Where these values are written. */
export const shownIn = (model: Model, variables: string[]): Place[] =>
  places(model, (node, screen) => Boolean(node.vars?.text && variables.includes(node.vars.text) && !screen.behaviors.bindings?.[node.id]));

/** What a click brings to the screen it leads to: « Jour et Heure ». */
export function brought(model: Model, screen: Screen, node: PNode, target: string | null): string | null {
  const labels = target ? keptBy(model, screen, node).filter((item) => shownIn(model, [item.variable]).some((place) => place.screen === target)).map((item) => item.label) : [];
  return labels.length > 2 ? `${labels[0]} et ${labels.length - 1} autres` : labels.join(" et ") || null;
}

/** The screens where a click gives the value that a text shows. */
export function giversOf(model: Model, screen: Screen, node: PNode): Place[] {
  const variable = node.type === "text" && !screen.behaviors.bindings?.[node.id] ? node.vars?.text : undefined;
  return variable && model.figma_variables?.[variable] ? setBy(model, variable) : [];
}

export interface Passing { nodes: PNode[]; values: string; to: Place[] }

/** What the clicks of a screen pass on, the elements that pass the same values together. */
export function passedFrom(model: Model, screen: Screen): Passing[] {
  const groups = new Map<string, Passing>();
  walk(screen.root, (node) => {
    const kept = keptBy(model, screen, node).filter((item) => shownIn(model, [item.variable]).length);
    if (!kept.length) return;
    const key = kept.map((item) => item.variable).sort().join();
    const group = groups.get(key) ?? { nodes: [], values: kept.map((item) => item.label).join(", "), to: shownIn(model, kept.map((item) => item.variable)) };
    group.nodes.push(node);
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** The texts of a screen that a click fills. */
export function filledIn(model: Model, screen: Screen): { node: PNode; value: string; from: Place[] }[] {
  const texts: { node: PNode; value: string; from: Place[] }[] = [];
  walk(screen.root, (node) => {
    const from = giversOf(model, screen, node);
    if (from.length) texts.push({ node, value: variableLabel(model, node.vars!.text!), from });
  });
  return texts;
}

/** What makes a layer appear that is hidden when the screen opens, by a variable of Figma (its own, or that of a layer around it). */
export function hiddenAtStart(model: Model, screen: Screen, node: PNode): { variable: string; by: { screen: string; name: string; node: PNode }[] } | null {
  let variable: string | null = null;
  walk(screen.root, (around) => {
    const own = around.vars?.visible;
    if (!variable && own && initial(model, own) === false && findNode(around, node.id)) variable = own;
  });
  if (!variable) return null;
  const by = model.screens.flatMap((place) => {
    const found: { screen: string; name: string; node: PNode }[] = [];
    walk(place.root, (item) => {
      if (sets(model, item, false, true).some((action) => action.variable === variable && !(action.value && "lit" in action.value && action.value.lit === false))) found.push({ screen: place.id, name: place.name, node: item });
    });
    return found;
  });
  return { variable, by };
}

/** The elements that give this value. */
export const setBy = (model: Model, variable: string): Place[] =>
  places(model, (node) => sets(model, node, false, true).some((action) => action.variable === variable));
