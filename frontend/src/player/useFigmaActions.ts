/** Les interactions dessinées dans Figma : leurs actions, leurs délais et leurs touches. */
import { type Dispatch, type MutableRefObject, type RefObject, type SetStateAction, useCallback, useEffect, useRef } from "react";
import { namedRects } from "./motion";
import { showValue, walkNodes } from "./nodes";
import type { PlayerState } from "./state";
import { createdRow, movedTo, rowFor, type RowView } from "./tables";
import type { FigmaAction, Model, PNode, Reaction, Screen, TableBinding, Transition } from "./types";
import type { Navigation } from "./useNavigation";
import { evaluate, variableValue } from "./variables";

export function useFigmaActions({ model, screens, state, setState, stateRef, rootRef, editing, tables, lasting, go, back, variantFlip, pending }: {
  model: Model;
  screens: Map<string, Screen>;
  state: PlayerState;
  setState: Dispatch<SetStateAction<PlayerState>>;
  stateRef: MutableRefObject<PlayerState>;
  rootRef: RefObject<HTMLDivElement>;
  editing: boolean;
  tables: { table: TableBinding }[];
  lasting: Set<string>;
  go: Navigation["go"];
  back: Navigation["back"];
  variantFlip: MutableRefObject<{ id: string; rects: Map<string, DOMRect>; transition: Transition } | null>;
  pending: MutableRefObject<{ acted: boolean } | null>;
}) {
  /** A layer opened « while hovering / while pressing »: it closes when the pointer leaves. */
  const temporary = useRef<string | null>(null);

  /** The actions of a Figma interaction, in order: go to a screen, open, swap or close an overlay,
   * scroll to a layer, change the variant of the instance, open a web link. */
  const runFigma = useCallback(function runFigma(actions: FigmaAction[], node: PNode | null, screenId: string, options: { temporary?: boolean; row?: RowView } = {}): void {
    const read = (id: string) => variableValue(id, { model, fvars: stateRef.current.fvars, modes: stateRef.current.modes });
    // « Se connecter » puts everything back as at the start: not what was booked or cancelled since.
    const sets = actions.filter((action) => action.kind === "setvar" && action.variable);
    const restarts = sets.length >= 4 && sets.every((action) => action.value && "lit" in action.value && action.value.lit === variableValue(action.variable!, { model, fvars: {}, modes: {} }));
    const chosenHere = new Set(Object.values(screens.get(screenId)?.behaviors.bindings ?? {}).filter((binding) => binding.chosen).map((binding) => binding.entity));
    const made: string[] = [];
    for (const action of actions) {
      const transition = action.transition ?? null;
      if (action.kind === "navigate" && action.screen) {
        if (options.temporary) temporary.current = `nav:${action.screen}`;
        go(action.screen, { transition });
      } else if (action.kind === "overlay" && action.screen) {
        if (options.temporary) temporary.current = action.screen;
        go(action.screen, { overlay: true, transition });
      } else if (action.kind === "swap" && action.screen && screens.has(action.screen)) {
        const target = action.screen;
        setState((current) => (current.overlay ? { ...current, overlay: target, transition } : { ...current, screen: target, transition }));
      } else if (action.kind === "back") {
        back();
      } else if (action.kind === "close") {
        setState((current) => ({ ...current, overlay: null }));
      } else if (action.kind === "scroll" && action.node) {
        const selector = `[data-pl-id="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(action.node) : action.node}"]`;
        rootRef.current?.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action.kind === "change" && node && action.props) {
        if (transition?.type === "SMART_ANIMATE") {
          const element = rootRef.current?.querySelector<HTMLElement>(`[data-pl-id="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(node.id) : node.id}"]`);
          if (element) variantFlip.current = { id: node.id, rects: namedRects(element), transition };
        }
        const key = `${screenId}:${node.id}`;
        const props = action.props;
        setState((current) => ({ ...current, variants: { ...current.variants, [key]: { ...(current.variants[key] ?? node.component?.props ?? {}), ...props } } }));
      } else if (action.kind === "url" && action.url && /^(https?:\/\/|mailto:|tel:)/i.test(action.url)) {
        if (pending.current) pending.current.acted = true;
        window.open(action.url, "_blank", "noopener,noreferrer");
      } else if (action.kind === "setvar" && action.variable) {
        const variable = action.variable;
        const current = stateRef.current;
        if (restarts && lasting.has(variable)) continue;
        if (options.row?.extra && options.row.row.inner.includes(variable)) {
          const id = options.row.record.id;
          const inside = evaluate(action.value, { model, fvars: current.fvars, modes: current.modes });
          setState((state) => ({ ...state, scoped: { ...state.scoped, [id]: { ...state.scoped[id], [variable]: inside } } }));
          continue;
        }
        // A record that was added is cancelled: it goes, not the row of the mockup drawn like it.
        const subject = tables.filter(({ table }) => chosenHere.has(table.entity)).map(({ table }) => {
          const record = (current.data[table.entity] ?? []).find((item) => item.id === current.current[table.entity]);
          const drawn = record && !table.rows.some((row) => row.record === record.id) ? rowFor({ ...table, rows: table.rows.filter((row) => !row.created) }, record) : null;
          return record && drawn ? { entity: table.entity, record, row: drawn.row } : null;
        }).find(Boolean);
        if (subject && lasting.has(variable)) {
          const on = Boolean(evaluate(action.value, { model, fvars: current.fvars, modes: current.modes }));
          const other = tables.flatMap(({ table }) => table.rows.filter((row) => row.visible === variable && !row.created && table.entity !== subject.entity).map((row) => ({ entity: table.entity, row })))[0];
          if (subject.row.visible === variable) {
            if (!on) setState((state) => ({ ...state, data: { ...state.data, [subject.entity]: (state.data[subject.entity] ?? []).filter((item) => item.id !== subject.record.id) } }));
            continue;
          }
          if (other) {
            const moved = movedTo(subject.record, subject.row, other.row, `${other.entity}_${Date.now().toString(36)}`);
            if (on) setState((state) => ({ ...state, data: { ...state.data, [other.entity]: [moved, ...(state.data[other.entity] ?? [])] } }));
            continue;
          }
        }
        const value = evaluate(action.value, { model, fvars: current.fvars, modes: current.modes });
        stateRef.current = { ...current, fvars: { ...current.fvars, [variable]: value } };
        setState((state) => ({ ...state, fvars: { ...state.fvars, [variable]: value } }));
        if (value) made.push(variable);
      } else if (action.kind === "setmode" && action.collection && action.mode) {
        const { collection, mode } = action;
        stateRef.current = { ...stateRef.current, modes: { ...stateRef.current.modes, [collection]: mode } };
        setState((state) => ({ ...state, modes: { ...state.modes, [collection]: mode } }));
      } else if (action.kind === "if") {
        const current = stateRef.current;
        const block = (action.blocks ?? []).find((item) => !item.condition || Boolean(evaluate(item.condition, { model, fvars: current.fvars, modes: current.modes })));
        if (block) runFigma(block.actions, node, screenId, options);
      }
    }
    // « Nouvelle réservation » is turned on: one more record, with the values chosen on the way.
    const done = new Set<string>();
    for (const { table } of tables) {
      const row = createdRow(table);
      if (!row?.visible || !made.includes(row.visible) || done.has(table.entity)) continue;
      done.add(table.entity);
      const values = { ...row.values, ...Object.fromEntries(Object.entries(row.created ?? {}).map(([name, id]) => [name, showValue(read(id))])) };
      const id = `${table.entity}_${Date.now().toString(36)}`;
      setState((state) => {
        const records = state.data[table.entity] ?? [];
        const known = records.find((record) => Object.entries(values).every(([name, value]) => record[name] === value));
        return known ? state : { ...state, data: { ...state.data, [table.entity]: [...records, { id, ...values, _made: true }] } };
      });
    }
  }, [go, back, screens, model, tables, lasting]);

  const closeTemporary = useCallback(() => {
    const opened = temporary.current;
    temporary.current = null;
    if (!opened) return;
    if (opened.startsWith("nav:")) return back();
    setState((current) => (current.overlay === opened ? { ...current, overlay: null } : current));
  }, [back]);

  // « After delay » interactions: once each time a screen (or an overlay) is shown, as in Figma.
  const armTimeouts = useCallback((id: string | null) => {
    if (!id || editing) return () => undefined;
    const timers: number[] = [];
    walkNodes(screens.get(id)?.root, (node) => {
      for (const reaction of node.reactions ?? []) {
        if (reaction.trigger === "timeout") timers.push(window.setTimeout(() => runFigma(reaction.actions, node, id), reaction.delay ?? 800));
      }
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [editing, screens, runFigma]);
  useEffect(() => armTimeouts(state.screen), [state.screen, armTimeouts]);
  useEffect(() => armTimeouts(state.overlay), [state.overlay, armTimeouts]);

  // « Key pressed » interactions (the overlay first, then the screen under it).
  useEffect(() => {
    if (editing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && event.key !== "Escape") return;
      for (const id of [stateRef.current.overlay, stateRef.current.screen]) {
        if (!id) continue;
        let found: { node: PNode; reaction: Reaction } | null = null;
        walkNodes(screens.get(id)?.root, (node) => {
          for (const reaction of node.reactions ?? []) {
            if (!found && reaction.trigger === "key" && reaction.keys?.includes(event.keyCode)) found = { node, reaction };
          }
        });
        if (found) {
          event.preventDefault();
          const { node, reaction } = found as { node: PNode; reaction: Reaction };
          runFigma(reaction.actions, node, id);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, screens, runFigma]);

  return { runFigma, closeTemporary, temporary };
}

export type RunFigma = ReturnType<typeof useFigmaActions>["runFigma"];
