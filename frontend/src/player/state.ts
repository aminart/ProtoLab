/** L’état du prototype pendant l’essai, et son départ. */
import { cloneSeed } from "./engine";
import type { Asked } from "./query";
import { readMemory } from "./tables";
import type { DataRecord, Model, Transition } from "./types";

export interface PlayerState {
  screen: string;
  history: string[];
  data: Record<string, DataRecord[]>;
  current: Record<string, string>;
  forms: Record<string, Record<string, string | boolean>>;
  errors: Record<string, Record<string, string>>;
  /** Screen open over the current one (modal, message, menu). */
  overlay: string | null;
  /** Variant chosen by a click on an interactive component, by "screen:node". */
  variants: Record<string, Record<string, string>>;
  /** How the last screen came in. */
  transition: Transition | null;
  /** Variables of the prototype (connecté, rôle, panier…). */
  vars: Record<string, unknown>;
  /** Screens where an action failed in the « panne » scenario: their « erreur » state shows. */
  failed: string[];
  /** What the tester typed, by field name: shown by {{nom}} texts and in the same field on other screens. */
  typed: Record<string, string>;
  /** Figma variables changed during the test (« set variable »), by id. */
  fvars: Record<string, unknown>;
  /** Mode chosen for a collection of Figma variables (light / dark…), by collection id. */
  modes: Record<string, string>;
  /** What opens inside the row of a record that was added (its preview…), by record: each has its own. */
  scoped: Record<string, Record<string, unknown>>;
  /** What was asked of a list: the chip chosen, its order. By "screen:list". */
  asked: Record<string, { chip?: string | null; sort?: Asked["sort"] }>;
}

/** The data at the start: as drawn, but for the basket, empty when the test does not start on it. */
function startingData(model: Model, start: string): Record<string, DataRecord[]> {
  const data = cloneSeed(model.seed);
  const shown = model.screens.find((item) => item.id === start);
  const listed = new Set(Object.values(shown?.behaviors.lists ?? {}).map((list) => list.entity));
  for (const name of model.starts_empty ?? []) if (!listed.has(name)) data[name] = [];
  return data;
}

export function initialState(model: Model, screen?: string | null, profile?: string | null, drawn = false): PlayerState {
  const profileStart = model.profiles?.find((item) => item.id === profile)?.start;
  const start = screen && model.screens.some((s) => s.id === screen) ? screen : profileStart ?? model.start ?? model.screens[0]?.id ?? "";
  return {
    screen: start,
    history: [],
    data: drawn ? cloneSeed(model.seed) : startingData(model, start),
    current: {},
    forms: {},
    errors: {},
    overlay: null,
    variants: {},
    transition: null,
    vars: Object.fromEntries((model.variables ?? []).map((variable) => [variable.name, variable.initial])),
    failed: [],
    typed: {},
    fvars: {},
    modes: {},
    scoped: {},
    asked: {},
  };
}

/** The state at the start, with what an earlier visit left on this device. */
export function rememberedState(model: Model, screen: string | null | undefined, profile: string | null | undefined, drawn: boolean, place: string | null): PlayerState {
  const state = initialState(model, screen, profile, drawn);
  const kept = place ? readMemory(place) : null;
  return kept ? { ...state, data: { ...state.data, ...kept.data }, fvars: kept.fvars, typed: kept.typed, vars: { ...state.vars, ...kept.vars } } : state;
}
