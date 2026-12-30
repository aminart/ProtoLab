/** Un écran et ses calques : ce que tout le reste consulte. */
import { componentKey } from "../components";
import { originalIndex } from "../nodes";
import type { DataRecord, PNode, Reaction, ReactionTrigger, Screen } from "../types";
import type { PlayerEnv, RenderContext } from "./env";

export function screenBase(s: PlayerEnv, screen: Screen, over: boolean) {
  const { model, state, setState, editing, scenario, height } = s;

  const whole = Boolean(height) && !editing && !over;
  const nodesById = new Map<string, { node: PNode; parent: PNode | null }>();
  const indexNodes = (node: PNode | null | undefined, parent: PNode | null) => {
    if (!node) return;
    nodesById.set(node.id, { node, parent });
    for (const child of node.children ?? []) indexNodes(child, node);
  };
  indexNodes(screen.root, null);
  const variantKey = (nodeId: string) => `${screen.id}:${nodeId}`;
  const settingOf = (node: PNode) => {
    const key = componentKey(node);
    return key ? model.components?.[key] : undefined;
  };
  const filterNodes = new Set(Object.values(screen.behaviors.lists ?? {}).flatMap((list) => (list.filters ?? []).map((filter) => filter.node)));
  /** The « panne » and « vide » scenarios of the test. */
  const failing = scenario === "error" && !editing;
  const emptyData = scenario === "empty" && !editing;
  const propsOf = (nodeId: string): Record<string, string> => state.variants[variantKey(nodeId)] ?? nodesById.get(nodeId)?.node.component?.props ?? {};
  const chooseVariants = (changes: Record<string, Record<string, string>>) =>
    setState((current) => ({ ...current, variants: { ...current.variants, ...Object.fromEntries(Object.entries(changes).map(([id, props]) => [variantKey(id), props])) } }));

  /** The value of a field: typed on this screen, else typed in a field of the same name before. */
  const fieldValue = (nodeId: string, form: Record<string, string | boolean>, typed: Record<string, string>, rule = screen.behaviors.fields?.[nodeId]): string => {
    if (form[nodeId] !== undefined) return String(form[nodeId]);
    return rule?.field ? typed[rule.field] ?? "" : "";
  };

  const behaviors = screen.behaviors;
  const values = state.forms[screen.id] ?? {};
  const errors = state.errors[screen.id] ?? {};
  const theme = model.theme;

  const currentRecord = (entity: string): DataRecord | undefined => {
    const list = state.data[entity] ?? [];
    return list.find((item) => item.id === state.current[entity]) ?? list[0];
  };

  /** The item clicked in a list, if any. */
  const chosenRecord = (entity: string): DataRecord | undefined =>
    editing ? undefined : (state.data[entity] ?? []).find((item) => item.id === state.current[entity]);

  /** A layer of a list item that changes from one item to the next: the one of the matching item of the mockup. */
  const swapped = (node: PNode, ctx: RenderContext): PNode | null => {
    const choices = ctx.record?.swaps?.[node.id];
    if (!choices?.length || !ctx.record) return null;
    const index = originalIndex(ctx.record.record, ctx.record.originals ?? []);
    const id = choices[Math.min(index, choices.length - 1)];
    if (!id || id === node.id) return null;
    return nodesById.get(id)?.node ?? null;
  };

  const reactionsOf = (node: PNode, trigger: ReactionTrigger): Reaction[] => (node.reactions ?? []).filter((reaction) => reaction.trigger === trigger);

  return { ...s, screen, over, whole, nodesById, variantKey, settingOf, filterNodes, failing, emptyData, propsOf, chooseVariants, fieldValue, behaviors, values, errors, theme, currentRecord, chosenRecord, swapped, reactionsOf };
}

export type Base = ReturnType<typeof screenBase>;
