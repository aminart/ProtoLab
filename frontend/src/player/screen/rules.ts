/** Les règles écrites en français et les cas particuliers d’un écran, au clic. */
import { compare, parseNumber } from "../engine";
import { type Effect, holds, type Names, namesOf, readRule, showResult, type Subject, typedIn, work, type World } from "../rules";
import type { PlayerState } from "../state";
import type { Branch, DataRecord } from "../types";
import { variableValue } from "../variables";
import type { WithData } from "./data";

export function screenRules(s: WithData) {
  const { model, setState, stateRef, screens, entities, tables, ruleNames, setAlert, setNotice, screen, fieldValue,
    standing } = s;

  const names = (): Names => {
    if (!ruleNames.has(screen.id)) ruleNames.set(screen.id, namesOf(model, screen));
    return ruleNames.get(screen.id)!;
  };
  const worldOf = (record?: { entity: string; record: DataRecord }): World => {
    const now = stateRef.current;
    const form = now.forms[screen.id] ?? {};
    return {
      records: (entity) => (tables.some((item) => item.table.entity === entity) ? standing(entity) : now.data[entity] ?? []),
      valueOf: (subject) => {
        if (subject.kind === "checked") return Boolean(form[subject.key]);
        if (subject.kind === "variable") return now.vars[subject.key];
        if (subject.kind === "figma") return variableValue(subject.key, { model, fvars: now.fvars, modes: now.modes });
        if (subject.kind === "typed") {
          const own = Object.entries(screen.behaviors.fields ?? {}).find(([, rule]) => rule.field === subject.key);
          return own ? fieldValue(own[0], form, now.typed, own[1]) : now.typed[subject.key] ?? "";
        }
        if (record && record.entity === subject.entity) return record.record[subject.key];
        const list = now.data[subject.entity ?? ""] ?? [];
        return (list.find((item) => item.id === now.current[subject.entity ?? ""]) ?? list[0])?.[subject.key];
      },
    };
  };
  const assign = (subject: Subject, value: unknown, record?: { entity: string; record: DataRecord }) => {
    const yes = value === true || /^(oui|vrai|true)$/i.test(String(value));
    const change = (now: PlayerState): PlayerState => {
      if (subject.kind === "variable") {
        const type = model.variables?.find((item) => item.name === subject.key)?.type;
        return { ...now, vars: { ...now.vars, [subject.key]: type === "bool" ? yes : type === "number" ? parseNumber(String(value)) ?? 0 : String(value) } };
      }
      if (subject.kind === "figma") {
        const type = model.figma_variables?.[subject.key]?.type;
        return { ...now, fvars: { ...now.fvars, [subject.key]: type === "BOOLEAN" ? yes : type === "FLOAT" ? parseNumber(String(value)) ?? 0 : showResult(value) } };
      }
      if (subject.kind === "typed") {
        const own = Object.entries(screen.behaviors.fields ?? {}).find(([, rule]) => rule.field === subject.key)?.[0];
        return { ...now, typed: { ...now.typed, [subject.key]: showResult(value) }, ...(own ? { forms: { ...now.forms, [screen.id]: { ...now.forms[screen.id], [own]: showResult(value) } } } : {}) };
      }
      const entity = subject.entity ?? "";
      const id = record?.entity === entity ? record.record.id : now.current[entity] || now.data[entity]?.[0]?.id;
      const number = entities.get(entity)?.fields.find((field) => field.name === subject.key)?.type === "number";
      return { ...now, data: { ...now.data, [entity]: (now.data[entity] ?? []).map((item) => (item.id === id ? { ...item, [subject.key]: number ? value : showResult(value) } : item)) } };
    };
    stateRef.current = change(stateRef.current);
    setState(change);
  };

  /** The first special case of a button that holds: what was typed, a box, a list, a variable. */
  const caseOf = (branches: Branch[] | undefined): Branch | undefined => {
    const now = stateRef.current;
    const form = now.forms[screen.id] ?? {};
    return branches?.find((branch) => {
      if (!branch.from) return false;
      const own = Object.entries(screen.behaviors.fields ?? {}).find(([, rule]) => rule.field === branch.field);
      const value = branch.from === "typed" ? (own ? fieldValue(own[0], form, now.typed, own[1]) : now.typed[branch.field] ?? "")
        : branch.from === "checked" ? (form[branch.field] ? "oui" : "")
        : branch.from === "count" ? (now.data[branch.field] ?? []).length || (branch.op === "empty" || branch.op === "not_empty" ? "" : 0)
        : now.vars[branch.field];
      return compare(typeof value === "boolean" ? String(value) : value, branch.op, branch.value);
    });
  };

  /** A special case says no: its message under the field, and the « erreur » state of the screen if it is drawn. */
  const refuse = (branch: Branch) => {
    const card = screen.state_of ?? screen.id;
    const drawn = screens.get(card)?.states?.some((item) => item.scenario === "error");
    const field = branch.from === "typed" ? Object.entries(screen.behaviors.fields ?? {}).find(([, rule]) => rule.field === branch.field)?.[0] : undefined;
    if (!field && !drawn) return setAlert(branch.message ?? "");
    setState((current) => ({
      ...current,
      ...(drawn ? { failed: [...new Set([...current.failed, card])] } : {}),
      ...(field ? { errors: { ...current.errors, [screen.id]: { [field]: branch.message ?? "" } } } : {}),
    }));
  };

  /** The rules of an element, in order: they change values, then may say something or lead elsewhere. */
  const followRules = (nodeId: string | undefined, record?: { entity: string; record: DataRecord }, submitting = false): { stop: boolean; back?: boolean; target?: string } => {
    for (const line of (nodeId && screen.behaviors.rules?.[nodeId]?.lines) || []) {
      const rule = readRule(line, names()).value;
      if (!rule) continue;
      const effects: Effect[] = !rule.when || holds(rule.when, worldOf(record)) ? rule.then : rule.otherwise;
      let end: { stop: boolean; back?: boolean; target?: string } | null = null;
      for (const effect of effects) {
        if (effect.do === "set") assign(effect.subject, work(effect.value, worldOf(record)), record);
        else if (effect.do === "say") {
          // « Si le mot de passe n'est pas… »: said under the field, as a form does.
          const fields = submitting && !effects.some((item) => item.do === "go" || item.do === "back" || item.do === "set") ? typedIn(rule.when).filter((key) => Object.values(screen.behaviors.fields ?? {}).some((item) => item.field === key)) : [];
          if (fields.length === 1) refuse({ from: "typed", field: fields[0], message: effect.text } as Branch);
          else setNotice(effect.text);
          end ??= { stop: true };
        }
        else if (effect.do === "stay") end ??= { stop: true };
        else if (effect.do === "back") end = { stop: true, back: true };
        else end = { stop: false, target: effect.screen };
      }
      if (end) return end;
    }
    return { stop: false };
  };

  return { ...s, names, worldOf, caseOf, refuse, followRules };
}

export type WithRules = ReturnType<typeof screenRules>;
