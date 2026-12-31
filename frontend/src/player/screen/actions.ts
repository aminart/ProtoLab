/** Ce que fait un clic, une saisie ou un geste sur un écran. */
import { componentKey } from "../components";
import { branchTarget, coerce, formatValue, parseNumber, validate } from "../engine";
import { appTransition } from "../motion";
import { drawnLabel, originalIndex } from "../nodes";
import { afterPress } from "../press";
import { rewriteActions } from "../tables";
import type { Action, Branch, DataRecord, FigmaAction, GestureAction, PNode, Screen } from "../types";
import { sameProps } from "../variants";
import type { WithDrag } from "./drag";
import type { RenderContext } from "./env";

export function screenActions(s: WithDrag) {
  const { model, state, setState, stateRef, screens, entities, tables, editing, scenario, setBusy, setAlert, inputSeen, go, back, runFigma, send,
    screen, nodesById, settingOf, filterNodes, failing, propsOf, chooseVariants, fieldValue, behaviors, values, chosenRecord, reactionsOf,
    chipOf, headerOf, chipNow, ask, caseOf, refuse, followRules, textOf } = s;

  const setValue = (nodeId: string, value: string) => {
    if (inputSeen.current !== `${screen.id}:${nodeId}`) {
      // Once per field, without what is typed.
      inputSeen.current = `${screen.id}:${nodeId}`;
      send({ type: "input", screen: screen.id, node: nodeId, label: drawnLabel(nodesById.get(nodeId)?.node ?? null) });
    }
    const name = screen.behaviors.fields?.[nodeId]?.field;
    setState((current) => {
      const form = current.forms[screen.id] ?? {};
      const errors = { ...(current.errors[screen.id] ?? {}) };
      delete errors[nodeId];
      return {
        ...current,
        forms: { ...current.forms, [screen.id]: { ...form, [nodeId]: value } },
        errors: { ...current.errors, [screen.id]: errors },
        ...(name ? { typed: { ...current.typed, [name]: value } } : {}),
      };
    });
  };

  const checkOnBlur = (nodeId: string) => afterPress(() => {
    const rule = screen.behaviors.fields?.[nodeId];
    const shown = stateRef.current;
    const value = String(shown.forms[screen.id]?.[nodeId] ?? "");
    // The click may have left the screen, or already shown the message.
    if (!rule || !value.trim() || (shown.screen !== screen.id && shown.overlay !== screen.id)) return;
    const message = validate(value, rule);
    if (message && shown.errors[screen.id]?.[nodeId] !== message) setState((current) => ({ ...current, errors: { ...current.errors, [screen.id]: { ...(current.errors[screen.id] ?? {}), [nodeId]: message } } }));
  });

  /** « Joindre un fichier »: the file picker opens, the name of the chosen file shows under the zone. */
  const pickFile = (node: PNode) => {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = () => {
      const name = input.files?.[0]?.name;
      if (name) setValue(node.id, name);
    };
    input.click();
  };

  const validateScreen = (target: Screen): Record<string, string> => {
    const errors: Record<string, string> = {};
    const values = stateRef.current.forms[target.id] ?? {};
    for (const [nodeId, rule] of Object.entries(target.behaviors.fields ?? {})) {
      const message = validate(fieldValue(nodeId, values, stateRef.current.typed, rule), rule);
      if (message) errors[nodeId] = message;
    }
    return errors;
  };
  const screenInvalid = Object.entries(behaviors.fields ?? {}).some(([nodeId, rule]) => validate(fieldValue(nodeId, values, state.typed, rule), rule) !== null);

  /** « Ajouter au panier »: the item clicked, or the one the screen shows, goes to the list; twice, it counts for two. */
  const collect = (action: Action, record: DataRecord | undefined, nodeId?: string) => {
    const into = action.into!;
    const source = action.entity ? record ?? chosenRecord(action.entity) : undefined;
    const kinds = new Map(entities.get(into)?.fields.map((field) => [field.name, field.type]));
    const made: Record<string, unknown> = {};
    for (const [name, from] of Object.entries(action.from ?? {})) {
      const layer = from.node ? nodesById.get(from.node)?.node : undefined;
      const drawn = action.entity && !source && from.field ? model.seed[action.entity]?.[0] : undefined;
      const item = source ?? (layer ? undefined : drawn);
      const text = from.value !== undefined ? String(from.value) : item && from.field ? formatValue(item[from.field], entities.get(action.entity!), from.field) : layer ? textOf(layer, { key: "" }) : "";
      const number = kinds.get(name) === "number" ? (item && from.field && typeof item[from.field] === "number" ? item[from.field] : parseNumber(text)) : null;
      made[name] = number ?? text;
    }
    const photo = action.photos?.refs[source ? originalIndex(source, action.photos.originals) : 0];
    if (photo) made._photo = photo;
    const counted = action.quantity;
    setState((current) => {
      const list = current.data[into] ?? [];
      const same = list.find((item) => Object.entries(made).every(([name, value]) => String(item[name] ?? "") === String(value ?? "")));
      if (same && !counted) return current;
      const next = same
        ? list.map((item) => (item === same ? { ...item, [counted!]: (Number(item[counted!]) || 0) + 1 } : item))
        : [...list, { ...made, ...(counted ? { [counted]: 1 } : {}), id: `${into}_${Date.now().toString(36)}_${list.length}` } as DataRecord];
      return { ...current, data: { ...current.data, [into]: next } };
    });
    const nav = nodeId ? nodesById.get(nodeId)?.node.nav : undefined;
    const special = caseOf(action.branches);
    const target = special?.target ?? action.target;
    if (target) go(target, { overlay: nav?.screen === target && nav?.overlay, transition: action.transition ? appTransition(action.transition) : undefined });
  };

  /** `keep`: what Figma also changes at this click, done once nothing holds it back. */
  const runAction = (action: Action, record?: DataRecord, nodeId?: string, keep?: () => void) => {
    const snapshot = stateRef.current;
    const entity = action.entity;
    if ((action.type === "toggle" || action.type === "select") && nodeId && action.props) {
      const original = nodesById.get(nodeId)?.node.component?.props ?? {};
      const current = propsOf(nodeId);
      const wanted = { ...current, ...action.props };
      if (action.type === "toggle") return chooseVariants({ [nodeId]: sameProps(current, wanted) ? original : wanted });
      const changes: Record<string, Record<string, string>> = { [nodeId]: wanted };
      const parent = nodesById.get(nodeId)?.parent;
      const setKey = nodesById.get(nodeId)?.node.component?.setKey;
      // Not chosen any more: the value the others of the group have in the mockup (the clicked one may be the one chosen there).
      const group = (parent?.children ?? []).filter((item) => item.component?.setKey === setKey);
      const off = Object.fromEntries(Object.entries(action.props).flatMap(([key, value]) => {
        const other = [original[key], ...group.map((item) => item.component?.props[key])].find((one) => one !== undefined && one !== value);
        return other === undefined ? [] : [[key, other]];
      }));
      for (const sibling of parent?.children ?? []) {
        if (sibling.id !== nodeId && sibling.component?.setKey === setKey && sameProps(propsOf(sibling.id), { ...propsOf(sibling.id), ...action.props })) {
          changes[sibling.id] = { ...propsOf(sibling.id), ...off };
        }
      }
      return chooseVariants(changes);
    }
    if (action.type === "variable" && action.variable) {
      const name = action.variable;
      setState((current) => {
        const value = current.vars[name];
        const next = action.op === "toggle" ? !value : action.op === "add" ? Number(value ?? 0) + Number(action.value ?? 1) : action.value;
        return { ...current, vars: { ...current.vars, [name]: next } };
      });
      return action.target ? go(action.target, { transition: action.transition ? appTransition(action.transition) : undefined }) : undefined;
    }
    if (action.type === "collect" && action.into) return collect(action, record, nodeId);
    if (action.type === "step" && entity && action.field) {
      const id = record?.id ?? snapshot.current[entity];
      const field = action.field;
      setState((current) => ({
        ...current,
        data: { ...current.data, [entity]: (current.data[entity] ?? []).flatMap((item) => {
          if (item.id !== id) return [item];
          const next = (Number(item[field]) || 0) + Number(action.value ?? 1);
          return next > 0 ? [{ ...item, [field]: next }] : [];
        }) },
      }));
      return;
    }
    const special = action.type === "navigate" ? caseOf(action.branches) : undefined;
    if (special?.message) return refuse(special);
    if (action.type === "navigate" || action.type === "back") keep?.();
    if (special?.target) return go(special.target);
    if (action.type === "navigate") return go(action.target, { transition: action.transition ? appTransition(action.transition) : undefined });
    if (action.type === "back") return back();
    if (action.type === "submit") {
      const errors = validateScreen(screen);
      if (failing && !Object.keys(errors).length) {
        // The « panne » scenario: the « erreur » state of the screen when there is one, else a message.
        const card = screen.state_of ?? screen.id;
        if (screens.get(card)?.states?.some((item) => item.scenario === "error")) {
          setState((current) => ({ ...current, failed: [...new Set([...current.failed, card])] }));
        } else {
          setAlert("Le service ne répond pas. Réessayez dans un instant.");
        }
        return;
      }
      if (Object.keys(errors).length) {
        setState((current) => ({ ...current, errors: { ...current.errors, [screen.id]: errors } }));
        return;
      }
      const card = screen.state_of ? screens.get(screen.state_of) : undefined;
      // The drawing of an error has no link of its own: its button does what that of the screen does.
      const twin = card && Object.values(card.behaviors.actions ?? {}).find((item) => item.type === "submit" && (item.target || item.branches?.length));
      const ruled = followRules(nodeId, entity && record ? { entity, record } : undefined, true);
      if (ruled.back) return back();
      if (ruled.stop) return;
      const wanted = ruled.target ? { target: ruled.target } as Branch : caseOf(action.branches?.length ? action.branches : twin?.branches);
      if (wanted?.message) return refuse(wanted);
      // A form that adds a record says it all.
      if (!entity) keep?.();
      const values = snapshot.forms[screen.id] ?? {};
      let next = stateRef.current.data;
      let current = snapshot.current;
      let created: Record<string, unknown> = {};
      if (entity) {
        created = { id: `${entity}_${Date.now().toString(36)}` };
        for (const [nodeId, rule] of Object.entries(screen.behaviors.fields ?? {})) {
          if (rule.entity === entity && rule.field) created[rule.field] = coerce(fieldValue(nodeId, values, snapshot.typed, rule), rule);
        }
        Object.assign(created, action.set ?? {});
        next = { ...next, [entity]: [created as DataRecord, ...(next[entity] ?? [])] };
        current = { ...snapshot.current, [entity]: String(created.id) };
      }
      // Without a target of its own, « Envoyer » goes where its link says (the next card of the tree).
      const target = wanted?.target ?? branchTarget(created, action.branches) ?? action.target ?? (nodeId ? nodesById.get(nodeId)?.node.nav?.screen : undefined) ?? twin?.target ?? null;
      setState((state) => ({
        ...state,
        ...(entity ? { data: next } : {}),
        current,
        forms: { ...state.forms, [screen.id]: {} },
        errors: { ...state.errors, [screen.id]: {} },
        failed: state.failed.filter((item) => item !== (screen.state_of ?? screen.id)),
        ...(target && screens.has(target) ? { screen: target, history: [...state.history, state.screen] } : {}),
      }));
      return;
    }
    if (!entity) return go(action.target);
    const recordId = record?.id ?? snapshot.current[entity] ?? snapshot.data[entity]?.[0]?.id;
    if (action.type === "delete") {
      setState((state) => ({
        ...state,
        data: { ...state.data, [entity]: (state.data[entity] ?? []).filter((item) => item.id !== recordId) },
        current: { ...state.current, [entity]: "" },
      }));
      // A line removed from its list: one stays on the list.
      return action.target ? go(action.target) : record ? undefined : back();
    }
    if (action.type === "set") {
      setState((state) => ({
        ...state,
        data: { ...state.data, [entity]: (state.data[entity] ?? []).map((item) => (item.id === recordId ? { ...item, ...(action.set ?? {}) } : item)) },
      }));
      const updated = { ...(snapshot.data[entity] ?? []).find((item) => item.id === recordId), ...(action.set ?? {}) };
      return go(branchTarget(updated, action.branches) ?? action.target);
    }
  };

  /** A click on a button that sends or goes on: it loads for a moment first (longer in the « chargement lent » scenario). */
  const onClickNode = (node: PNode, ctx: RenderContext) => {
    const action = screen.behaviors.actions?.[node.id];
    const key = componentKey(node);
    const isButton = node.role === "button" || (key && model.components?.[key]?.kind === "button");
    const sends = action?.type === "submit" ? !Object.keys(validateScreen(screen)).length : (action?.type === "navigate" || (!action && node.nav?.kind === "navigate" && !node.nav.overlay));
    if (model.settings?.loading !== false && isButton && sends && !ctx.record) {
      const wait = scenario === "loading" ? 3000 : model.settings?.loading_ms ?? 800;
      setBusy(node.id);
      window.setTimeout(() => {
        setBusy(null);
        act(node, ctx);
      }, wait);
      return;
    }
    act(node, ctx);
  };

  const choose = (entity: string, id: string) => {
    stateRef.current = { ...stateRef.current, current: { ...stateRef.current.current, [entity]: id } };
    setState((current) => ({ ...current, current: { ...current.current, [entity]: id } }));
  };

  const act = (node: PNode, ctx: RenderContext) => {
    const action = screen.behaviors.actions?.[node.id];
    if (ctx.record) {
      setState((current) => ({ ...current, current: { ...current.current, [ctx.record!.entity]: ctx.record!.record.id } }));
    }
    const chip = chipOf.get(node.id);
    // Clicked again, without a « Tous » beside it: everything shows again.
    if (chip) return ask(chip.list, { chip: chipNow(chip.list).node === node.id && !chip.chips.options.some((option) => option.value === null) ? null : chip.value });
    const header = headerOf.get(node.id);
    if (header) {
      const sort = state.asked[`${screen.id}:${header.list}`]?.sort;
      return ask(header.list, { sort: sort?.field === header.field ? (sort.order === "asc" ? { field: header.field, order: "desc" } : null) : { field: header.field, order: "asc" } });
    }
    if (ctx.row) choose(ctx.row.entity, ctx.row.record.id);
    else if (ctx.digest) choose(ctx.digest.entity, ctx.digest.id);
    else if (!editing) {
      // Opened from elsewhere (« Prochain rendez-vous »), a detail is that of the mockup again.
      const targets = new Set([node.nav?.screen, ...reactionsOf(node, "click").flatMap((reaction) => reaction.actions.map((item) => item.screen))]);
      for (const { table } of tables) {
        const tied = (id: string | undefined) => Object.values((id && screens.get(id)?.behaviors.bindings) || {}).some((binding) => binding.chosen && binding.entity === table.entity);
        if (!tied(screen.id) && [...targets].some(tied)) choose(table.entity, "");
      }
    }
    // Another way chosen in ProtoLab: what the click changes (the day, the time) still happens.
    const changes = (actions: FigmaAction[]): FigmaAction[] => actions.flatMap((item) => (item.kind === "if" ? [{ ...item, blocks: item.blocks?.map((block) => ({ ...block, actions: changes(block.actions) })) }] : ["setvar", "setmode", "change"].includes(item.kind) ? [item] : []));
    const keep = () => {
      const kept = changes(reactionsOf(node, "click").flatMap((reaction) => reaction.actions));
      if (kept.length) runFigma(rewriteActions(kept, ctx.row?.changes ?? []), node, screen.id, ctx.row ? { row: ctx.row } : {});
    };
    if (action?.type !== "submit") {
      const ruled = followRules(node.id, ctx.record ?? ctx.row);
      if (ruled.back) return back();
      if (ruled.stop) return;
      if (ruled.target) {
        // What the click changes still happens; only the way is another one.
        if (action && !["navigate", "back"].includes(action.type)) return runAction({ ...action, target: ruled.target, branches: undefined }, ctx.record?.record, node.id);
        keep();
        return go(ruled.target);
      }
    }
    if (action) return runAction(action, ctx.record?.record, node.id, keep);
    if (node.role === "upload" && !reactionsOf(node, "click").length) return pickFile(node);
    if (filterNodes.has(node.id)) {
      setState((current) => {
        const form = current.forms[screen.id] ?? {};
        return { ...current, forms: { ...current.forms, [screen.id]: { ...form, [node.id]: !form[node.id] } } };
      });
      return;
    }
    // The interactions of Figma, all their actions in order (unless the link was changed in ProtoLab).
    const clicks = reactionsOf(node, "click");
    if (clicks.length && !node.nav?.source && !(ctx.record?.isRoot && ctx.record.target)) {
      const actions = clicks.flatMap((reaction) => reaction.actions);
      if (!ctx.row) return runFigma(actions, node, screen.id);
      if (ctx.row.row.created) {
        // Its summary speaks of this one, not of the last one made.
        const scope = ctx.row.scope;
        stateRef.current = { ...stateRef.current, fvars: { ...stateRef.current.fvars, ...scope } };
        setState((current) => ({ ...current, fvars: { ...current.fvars, ...scope } }));
      }
      return runFigma(rewriteActions(actions, ctx.row.changes), node, screen.id, { row: ctx.row });
    }
    if (node.change?.click && node.component && !node.nav) {
      return chooseVariants({ [node.id]: { ...propsOf(node.id), ...node.change.click } });
    }
    const setting = settingOf(node);
    const clickProps = setting?.click ? setting.states[setting.click]?.props : null;
    if (clickProps && node.component && !node.nav) {
      // A custom state set in ProtoLab: a click shows it, a second click goes back.
      const rest = setting!.states.rest?.props ?? node.component.props;
      return chooseVariants({ [node.id]: sameProps(propsOf(node.id), clickProps) ? rest : clickProps });
    }
    if (node.role === "checkbox") {
      setState((current) => {
        const form = current.forms[screen.id] ?? {};
        return { ...current, forms: { ...current.forms, [screen.id]: { ...form, [node.id]: !form[node.id] } } };
      });
      return;
    }
    if (ctx.record?.isRoot && ctx.record.target) return go(ctx.record.target);
    const nav = node.nav;
    if (!nav) return;
    if (nav.kind === "back") return back();
    if (nav.kind === "url" && nav.url) {
      // Only web, mail and phone links (a « javascript: » link of an old model is not followed).
      if (/^(https?:\/\/|mailto:|tel:)/i.test(nav.url)) window.open(nav.url, "_blank", "noopener,noreferrer");
      return;
    }
    go(nav.screen, { overlay: nav.overlay, transition: nav.transition });
  };

  const runGesture = (does: GestureAction, ctx: RenderContext) => {
    const subject = ctx.record ?? ctx.row;
    if (does.type === "back") return back();
    if (does.type === "delete") {
      if (subject) setState((current) => ({ ...current, data: { ...current.data, [subject.entity]: (current.data[subject.entity] ?? []).filter((item) => item.id !== subject.record.id) } }));
      return;
    }
    if (subject) choose(subject.entity, subject.record.id);
    go(does.target);
  };

  return { ...s, setValue, checkOnBlur, screenInvalid, onClickNode, runGesture };
}

export type WithActions = ReturnType<typeof screenActions>;
