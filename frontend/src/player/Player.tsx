/**
 * Lecteur du prototype : affiche un écran du modèle et le fait fonctionner (champs, boutons,
 * listes liées aux données, navigation). Un seul magasin de données pour tout le prototype :
 * ce que le participant crée sur un écran se retrouve sur les suivants. « Réinitialiser » repart
 * du jeu de départ figé.
 *
 * Styles en ligne uniquement (pas de Tailwind) : le même composant sert dans l'app et dans
 * l'export HTML autonome.
 */
import { useFonts } from "./fonts";
import { Suspense, forwardRef, lazy, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { allTables, cellText, createdRow, isMade, memoryPlace, movedTo, readMemory, rewriteActions, rowFor, rowShown, viewOf, writeMemory, type RowView } from "./tables";
import { branchTarget, cloneSeed, coerce, compare, formatValue, parseNumber, validate } from "./engine";
import { afterPress } from "./press";
import { agree, digestRecord, dressed, orders, select, type Asked } from "./query";
import { holds, namesOf, readFormula, readRule, typedIn, showResult, work, type Effect, type Names, type Subject, type World } from "./rules";
import { swipe, usePull, edgeBack } from "./gestures";
import type { Action, Branch, Condition, DataRecord, Device, ListBinding, Model, OverlaySettings, PNode, Scenario, Screen, TableBinding, TextBinding, Transition, TransitionKind, FigmaAction, GestureAction, Reaction, ReactionTrigger, Expr } from "./types";
import { adaptVariant, findVariant, layerIndex, norm, sameProps, targetProps, type InteractionState } from "./variants";
import { applyLook, candidateStates, componentKey } from "./components";
import type { FrameClick, PropValue } from "./ReactFrame";

// Loaded only by the prototypes that use React components (it brings React for the frames).
const ReactFrame = lazy(() => import("./ReactFrame"));

/** What places an element among the others, as opposed to what draws it. */
const PLACE = ["position", "left", "top", "right", "bottom", "margin", "marginLeft", "marginRight", "marginTop", "marginBottom", "width", "minWidth", "maxWidth", "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "order", "zIndex", "opacity"] as const;

export interface PlayerHandle {
  goTo: (screenId: string) => void;
  reset: () => void;
  /** Changes a variable of the prototype during the test. */
  setVariable: (name: string, value: unknown) => void;
  /** The variables as they are now. */
  variables: () => Record<string, unknown>;
  /** The screen under a point of the window, and where on it (0 to 1). */
  pointAt: (x: number, y: number) => { screen: string; x: number; y: number } | null;
  /** Where a screen is in the window, whole; null when it is not shown. */
  boxOf: (screenId: string) => DOMRect | null;
}

interface PlayerState {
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

interface RenderContext {
  key: string;
  /** Inside a row drawn by hand: the record it shows. */
  row?: RowView;
  /** Inside « Prochain rendez-vous »: the record it shows. */
  digest?: { entity: string; id: string };
  record?: { entity: string; record: DataRecord; fields: Record<string, string>; target: string | null; isRoot: boolean;
    swaps?: Record<string, string[]>; originals?: Record<string, unknown>[]; photo?: string[];
    /** The item can be dragged: its list (container) and its place in it. */
    drag?: { list: string; index: number; vertical: boolean; last: boolean } };
  input?: PNode;
  /** The field is drawn with its own variant (Error, Focus): no generic error style. */
  inputVariant?: boolean;
  inControl?: boolean;
  /** Inside a layer that stays in place while the screen scrolls. */
  inFixed?: boolean;
  /** Edit mode: the element a click selects (nearest component, field, button, link). */
  selectTarget?: PNode;
}

const SELECTED = "#4B5BEF";
const SELF = "\u0000self";

/** Where the named layers of an element are (names seen once only), and the element itself. */
function namedRects(element: HTMLElement): Map<string, DOMRect> {
  const counts = new Map<string, number>();
  const rects = new Map<string, DOMRect>();
  element.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((item) => {
    const name = item.dataset.plName ?? "";
    if (!name) return;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    rects.set(name, item.getBoundingClientRect());
  });
  for (const [name, count] of counts) if (count > 1) rects.delete(name);
  rects.set(SELF, element.getBoundingClientRect());
  return rects;
}

/** Moves and resizes an element from where it was to where it is now. */
function flipMove(element: HTMLElement, from: DOMRect, scale: number, duration: number, easing?: string): void {
  const to = element.getBoundingClientRect();
  if (!to.width || !to.height || typeof element.animate !== "function") return;
  const dx = (from.left - to.left) / scale;
  const dy = (from.top - to.top) / scale;
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
  element.animate(
    [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
    { duration, easing: easing ?? "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}

function walkNodes(node: PNode | null | undefined, visit: (node: PNode) => void): void {
  if (!node) return;
  visit(node);
  for (const child of node.children ?? []) walkNodes(child, visit);
}

type Handlers = Record<string, (event: never) => void>;

type VarState = { model: Model; fvars: Record<string, unknown>; modes: Record<string, string> };

/** The current value of a Figma variable: changed during the test, else its value in the current mode. */
export function variableValue(id: string, state: VarState, depth = 0): unknown {
  if (depth > 20) return null;
  if (Object.prototype.hasOwnProperty.call(state.fvars, id)) return state.fvars[id];
  const variable = state.model.figma_variables?.[id];
  if (!variable) return null;
  const collection = state.model.figma_collections?.[variable.collection];
  const mode = state.modes[variable.collection] ?? collection?.default ?? Object.keys(variable.values)[0];
  const value = variable.values[mode] ?? Object.values(variable.values)[0];
  if (value && typeof value === "object" && "var" in (value as Record<string, unknown>)) return variableValue(String((value as { var: string }).var), state, depth + 1);
  return value ?? null;
}

const toNumber = (value: unknown): number => (typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : parseFloat(String(value ?? "")) || 0);

/** A Figma expression (« si panier > 0 », « compteur + 1 »). */
export function evaluate(expr: Expr | null | undefined, state: VarState): unknown {
  if (!expr) return null;
  if ("lit" in expr) return expr.lit;
  if ("var" in expr) return variableValue(expr.var, state);
  const args = expr.args.map((arg) => evaluate(arg, state));
  const [a, b] = args;
  switch (expr.fn) {
    case "ADDITION": return typeof a === "string" || typeof b === "string" ? `${a ?? ""}${b ?? ""}` : toNumber(a) + toNumber(b);
    case "SUBTRACTION": return toNumber(a) - toNumber(b);
    case "MULTIPLICATION": return toNumber(a) * toNumber(b);
    case "DIVISION": return toNumber(b) === 0 ? 0 : toNumber(a) / toNumber(b);
    case "EQUALS": return a === b || String(a) === String(b);
    case "NOT_EQUAL": return !(a === b || String(a) === String(b));
    case "LESS_THAN": return toNumber(a) < toNumber(b);
    case "LESS_THAN_OR_EQUAL": return toNumber(a) <= toNumber(b);
    case "GREATER_THAN": return toNumber(a) > toNumber(b);
    case "GREATER_THAN_OR_EQUAL": return toNumber(a) >= toNumber(b);
    case "AND": return args.every(Boolean);
    case "OR": return args.some(Boolean);
    case "NOT": return !a;
    case "NEGATE": return -toNumber(a);
    default: return null;
  }
}

const SECRET = /mot de passe|password|mdp/i;
const isSecret = (input: PNode | undefined): boolean => Boolean(input && SECRET.test(`${input.input?.label ?? ""} ${input.name}`));

/** The eye drawn in a password field: the icon after the text. One before it (a padlock) is only drawn. */
function eyeOf(input: PNode | undefined): Set<string> {
  const icons = new Set<string>();
  let after = false;
  const visit = (node: PNode): void => {
    if (node.id === input?.input?.valueText) after = true;
    else if (node.type === "svg" && after) icons.add(node.id);
    (node.children ?? []).forEach(visit);
  };
  if (input) visit(input);
  return icons;
}

function showValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return String(value);
}

/** Which item of the mockup a record resembles most (same values), for the photos, icons and badges. */
function originalIndex(record: DataRecord, originals: Record<string, unknown>[]): number {
  let best = -1;
  let score = 0;
  originals.forEach((original, index) => {
    const same = Object.entries(original).filter(([key, value]) => String(record[key] ?? "") === String(value ?? "")).length;
    if (same > score) {
      score = same;
      best = index;
    }
  });
  if (best >= 0) return best;
  let hash = 0;
  for (const char of record.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return originals.length ? hash % originals.length : 0;
}

/** Two sets of event handlers on one element: both run. */
function mergeHandlers(first: Handlers, second: Handlers): Handlers {
  const merged: Handlers = { ...first };
  for (const [name, handler] of Object.entries(second)) {
    const before = merged[name];
    merged[name] = before ? (event: never) => { before(event); handler(event); } : handler;
  }
  return merged;
}

/** The data at the start: as drawn, but for the basket, empty when the test does not start on it. */
function startingData(model: Model, start: string): Record<string, DataRecord[]> {
  const data = cloneSeed(model.seed);
  const shown = model.screens.find((item) => item.id === start);
  const listed = new Set(Object.values(shown?.behaviors.lists ?? {}).map((list) => list.entity));
  for (const name of model.starts_empty ?? []) if (!listed.has(name)) data[name] = [];
  return data;
}

function initialState(model: Model, screen?: string | null, profile?: string | null, drawn = false): PlayerState {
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
function rememberedState(model: Model, screen: string | null | undefined, profile: string | null | undefined, drawn: boolean, place: string | null): PlayerState {
  const state = initialState(model, screen, profile, drawn);
  const kept = place ? readMemory(place) : null;
  return kept ? { ...state, data: { ...state.data, ...kept.data }, fvars: kept.fvars, typed: kept.typed, vars: { ...state.vars, ...kept.vars } } : state;
}

/** The transitions set in ProtoLab, as Figma transitions. Back: the other way. */
export function appTransition(kind: TransitionKind | undefined, backwards = false): Transition | null {
  if (kind === "fade") return { type: "DISSOLVE", direction: "", duration: 220 };
  if (kind === "slide") return { type: backwards ? "SLIDE_OUT" : "SLIDE_IN", direction: backwards ? "RIGHT" : "LEFT", duration: 340, easing: "cubic-bezier(.32,.72,0,1)" };
  if (kind === "smart") return { type: "SMART_ANIMATE", direction: "", duration: 420 };
  return null;
}

/** The format of a screen to show: its own, or the other one (desktop beside mobile). */
export function inFormat(screen: Screen, device: Device): Screen {
  const alt = screen.alt;
  if (!alt || !screen.root) return screen;
  const altWider = alt.width > screen.width;
  const wantWide = device === "desktop" || (device === "auto" && typeof window !== "undefined" && window.innerWidth >= 768);
  const useAlt = wantWide === altWider;
  return useAlt ? { ...screen, width: alt.width, height: alt.height, root: alt.root, behaviors: alt.behaviors, groups: alt.groups ?? [] } : screen;
}

/** Layer names that mean nothing (Frame 12, Rectangle): not used to pair layers across screens. */
const GENERIC_NAME = /^(frame|group|groupe|rectangle|vector|ellipse|line|text|auto layout|container)\s*\d*$/i;

const IMAGE_PLACEHOLDER = "linear-gradient(#D0D5DD, #D0D5DD)";

/** Figma transitions, approximated: dissolve, and the screen coming in from a side. */
function animation(transition: Transition | null | undefined): CSSProperties | undefined {
  if (!transition || transition.type === "INSTANT") return undefined;
  // Smart animation: the shared layers move (see useLayoutEffect); the rest fades in quickly.
  if (transition.type === "SMART_ANIMATE") return { animation: "pl-fade 200ms ease-out both" };
  const duration = Math.max(80, Math.min(transition.duration || 300, 1500));
  const moving = /MOVE|PUSH|SLIDE/.test(transition.type) && !/OUT/.test(transition.type);
  const name = moving ? { LEFT: "pl-in-left", RIGHT: "pl-in-right", TOP: "pl-in-up", BOTTOM: "pl-in-down" }[transition.direction] ?? "pl-fade" : "pl-fade";
  return { animation: `${name} ${duration}ms ${transition.easing ?? "cubic-bezier(.2,.7,.3,1)"} both` };
}

const DIRECTIONS: Record<string, [number, number]> = { LEFT: [-1, 0], RIGHT: [1, 0], TOP: [0, -1], BOTTOM: [0, 1] };
const motionTime = (transition: Transition) => (transition.type === "SMART_ANIMATE" ? 200 : Math.max(80, Math.min(transition.duration || 300, 1500)));

/** From one screen to the next, both move as in Figma: how far each travels, in % of the screen, and whether
 * the one that leaves goes away over the other (« Retour »). */
function crossing(transition: Transition): { enter: CSSProperties; leave: CSSProperties; leavesOver: boolean } {
  const way = DIRECTIONS[transition.direction];
  const [enter, leave] = (way && { MOVE_IN: [100, 0], SLIDE_IN: [100, 30], PUSH: [100, 100], MOVE_OUT: [0, 100], SLIDE_OUT: [30, 100] }[transition.type]) || [0, 0];
  if (!way || (!enter && !leave)) return { enter: animation({ ...transition, direction: "" })!, leave: {}, leavesOver: false };
  const timing = `${motionTime(transition)}ms ${transition.easing ?? "cubic-bezier(.2,.7,.3,1)"} both`;
  const shift = (amount: number) => ({ "--pl-x": `${way[0] * amount}%`, "--pl-y": `${way[1] * amount}%` });
  return {
    enter: { ...shift(-enter), animation: `pl-enter ${timing}` } as CSSProperties,
    leave: { ...shift(leave), animation: `pl-exit ${timing}` } as CSSProperties,
    leavesOver: /OUT/.test(transition.type),
  };
}

/** Without auto layout in Figma, each item of a list is at its own place: the records take these places in order,
 * and go on with the same step after the last one. Null: the list lays its items out itself. */
function itemPlaces(items: PNode[]): ((index: number) => { left: number; top: number }) | null {
  const at = items.map((item) => ({ left: parseFloat(String(item.style.left ?? "")), top: parseFloat(String(item.style.top ?? "")) }));
  if (at.length < 2 || items.some((item) => item.style.position !== "absolute") || at.some((place) => !Number.isFinite(place.left) || !Number.isFinite(place.top))) return null;
  // A grid: the period is a whole row.
  const row = at.filter((place) => Math.abs(place.top - at[0].top) < 2).length;
  const across = row === at.length;
  const period = across ? 1 : row;
  const step = across ? { left: at[1].left - at[0].left, top: 0 } : { left: 0, top: at[period].top - at[0].top };
  return (index) => {
    if (index < at.length) return at[index];
    const turns = Math.floor((index - at.length) / period) + 1;
    const from = at[at.length - period + ((index - at.length) % period)];
    return { left: from.left + step.left * turns, top: from.top + step.top * turns };
  };
}

/** A bar that follows its screen travels as far as it: the width of the screen, not its own. */
function barMotion(style: CSSProperties, bar: Bar): CSSProperties {
  const { "--pl-x": x, "--pl-y": y } = style as Record<string, string | undefined>;
  if (!x) return style;
  const [across, down] = [parseFloat(x) / 100, parseFloat(y ?? "0") / 100];
  return { ...style, "--pl-x": `calc(${across} * (${bar.style.width} + 2 * ${bar.style.left}))`, "--pl-y": `${down * 1000}px` } as CSSProperties;
}

/** How tall a screen has to be to show its content: a mockup drawn on a tall phone does not scroll for nothing. */
function contentHeight(root: PNode, drawn: number): number {
  // Stacked by Figma: the content itself says it.
  if (root.style.display === "flex") return 0;
  let bottom = 0;
  let bar = 0;
  for (const child of root.children ?? []) {
    const top = parseFloat(String(child.style.top ?? ""));
    const tall = parseFloat(String(child.style.height ?? ""));
    if (child.dock ?? child.fixed) {
      if (top > drawn / 2) bar = Math.max(bar, drawn - top);
    } else if (Number.isFinite(top) && Number.isFinite(tall)) bottom = Math.max(bottom, top + tall);
    else return drawn;
  }
  return Math.min(drawn, bottom + bar + 16);
}

/** A bar that stays in place while the screen scrolls, drawn beside the screen. */
interface Bar { key: string; name: string; bottom: boolean; height: string; style: CSSProperties; node: ReactNode }

const OVERLAY_ALIGN: Record<OverlaySettings["position"], CSSProperties> = {
  CENTER: { alignItems: "center", justifyContent: "center", padding: 16 },
  TOP_LEFT: { alignItems: "flex-start", justifyContent: "flex-start" },
  TOP_CENTER: { alignItems: "flex-start", justifyContent: "center", paddingTop: 12 },
  TOP_RIGHT: { alignItems: "flex-start", justifyContent: "flex-end" },
  BOTTOM_LEFT: { alignItems: "flex-end", justifyContent: "flex-start" },
  BOTTOM_CENTER: { alignItems: "flex-end", justifyContent: "center" },
  BOTTOM_RIGHT: { alignItems: "flex-end", justifyContent: "flex-end" },
};

function playerCss(primary: string): string {
  return `
.pl-root{--pl-primary:${primary}}
.pl-root *{box-sizing:border-box;scrollbar-width:none}
.pl-root *::-webkit-scrollbar{display:none}
.pl-input{border:0;background:transparent;outline:none;padding:0;margin:0;font:inherit;letter-spacing:inherit;resize:none}
.pl-input::placeholder{color:var(--pl-ph,#98A2B3);opacity:1}
.pl-field:focus-within{box-shadow:inset 0 0 0 2px var(--pl-primary) !important}
.pl-click{cursor:pointer}
.pl-click:hover{filter:brightness(0.96)}
.pl-press{cursor:pointer}
.pl-click:active,.pl-press:active{filter:brightness(0.9)}
.pl-click:focus-visible{outline:2px solid var(--pl-primary);outline-offset:2px}
.pl-hotspots .pl-click{outline:2px dashed rgba(47,84,235,.55);outline-offset:1px}
.pl-edit,.pl-edit *{cursor:default}
.pl-edit:focus{outline:none}
.pl-edit:focus-visible{outline:2px solid #4B5BEF;outline-offset:-2px}
.pl-edit .pl-input{pointer-events:none}
.pl-loading .pl-text{color:transparent !important;background:#EAECF0;border-radius:6px;animation:pl-pulse 1s ease-in-out infinite}
.pl-loading .pl-text *{color:transparent !important;text-decoration:none !important}
.pl-loading .pl-img{background:#EAECF0 !important;animation:pl-pulse 1s ease-in-out infinite}
@keyframes pl-pulse{50%{opacity:.55}}
@keyframes pl-fade{from{opacity:0}to{opacity:1}}
@keyframes pl-spin{to{transform:rotate(360deg)}}
.pl-spinner{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2.5px solid rgba(255,255,255,.45);border-top-color:#FFFFFF;box-shadow:0 0 0 1px rgba(16,24,40,.08);animation:pl-spin .8s linear infinite;pointer-events:none}
@keyframes pl-in-left{from{transform:translateX(100%)}to{transform:none}}
@keyframes pl-in-right{from{transform:translateX(-100%)}to{transform:none}}
@keyframes pl-in-up{from{transform:translateY(100%)}to{transform:none}}
@keyframes pl-in-down{from{transform:translateY(-100%)}to{transform:none}}
@keyframes pl-enter{from{transform:translate(var(--pl-x),var(--pl-y))}to{transform:none}}
@keyframes pl-exit{from{transform:none}to{transform:translate(var(--pl-x),var(--pl-y))}}
@media (prefers-reduced-motion: reduce){.pl-anim,.pl-bar{animation:none !important}.pl-leave{display:none}}
`;
}

/** One thing seen during a user test. x and y: where in the screen, from 0 to 1. */
export interface PlayerEvent {
  type: "screen" | "click" | "miss" | "input" | "error";
  screen: string;
  overlay?: string;
  node?: string;
  label?: string;
  x?: number;
  y?: number;
}

/** The text of a layer as drawn in the mockup: what a participant typed never gets in. */
function drawnLabel(node: PNode | null): string {
  if (!node) return "";
  const texts: string[] = [];
  walkNodes(node, (item) => { if (item.type === "text" && item.text) texts.push(item.text); });
  return (node.input?.label || texts.join(" ").trim() || node.name).slice(0, 80);
}

const INTERACTIVE = ".pl-click, input, select, textarea, button, [role=button], a";

export const Player = forwardRef<PlayerHandle, {
  model: Model;
  initialScreen?: string | null;
  showHotspots?: boolean;
  onScreenChange?: (screenId: string) => void;
  /** « edit » : un clic sélectionne l'élément au lieu de l'activer. */
  mode?: "test" | "edit";
  /** In edit mode: without the layers hidden at the start, as Figma draws the screen. */
  asDrawn?: boolean;
  selected?: string | null;
  onSelect?: (node: PNode | null) => void;
  /** Test scenario: as designed, empty lists, loading, or a failing service. */
  scenario?: Scenario;
  /** Test profile: its start screen, and the elements shown to it only. */
  profile?: string | null;
  /** Format shown when a screen has two (mobile and desktop). */
  device?: Device;
  /** What the participant of a user test does: never the values typed, only the names of the fields. */
  onEvent?: (event: PlayerEvent) => void;
  /** On a phone: the height to fill, in px of the mockup. The screen scrolls inside, its bars stay in view. */
  height?: number | null;
  /** Keeps the data on this device from one visit to the next, until « Réinitialiser ». Never in a user test. */
  remember?: boolean;
}>(function Player({ model, initialScreen, showHotspots, onScreenChange, mode = "test", asDrawn = false, selected = null, onSelect, scenario = "normal", profile = null, device = "auto", onEvent, height = null, remember = false }, ref) {
  const place = useMemo(() => (remember && mode !== "edit" ? memoryPlace(model) : null), [model, remember, mode]);
  const [state, setState] = useState<PlayerState>(() => rememberedState(model, initialScreen, profile, mode === "edit", place));
  // Element clicked while it loads (a button that turns), before its action runs.
  const [busy, setBusy] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastClick = useRef<HTMLElement | null>(null);
  // Smart animation: where the named layers were on the previous screen.
  const flip = useRef<{ rects: Map<string, DOMRect>; clicked: { name: string; rect: DOMRect } | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  // Said by a rule: neither good nor bad news.
  const [notice, setNotice] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [editHover, setEditHover] = useState<string | null>(null);
  // Passwords shown in clear (the eye of the field).
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  // A drag in progress: a « drag » interaction of Figma, or a carousel dragged with the mouse.
  const dragStart = useRef<{ x: number; y: number; id: string } | null>(null);
  // Drag and drop of a list item: what is dragged, and where it would land.
  const dragged = useRef<{ entity: string; id: string; list: string } | null>(null);
  const [dropAt, setDropAt] = useState<{ list: string; index: number } | null>(null);
  // The latest drop place, read when the finger lifts (the state of the render may be older).
  const dropRef = useRef<{ list: string; index: number } | null>(null);
  // How to move a record into each list shown (screen and overlay each have their own).
  const movers = useRef(new Map<string, (list: string, index: number) => void>());
  // A drag with the finger just ended: the tap that follows is not a click.
  const touchDragged = useRef(false);
  const panning = useRef<{ el: HTMLElement; x: number; left: number; moved: boolean; snap: string; behavior: string } | null>(null);
  const editing = mode === "edit";
  const screens = useMemo(() => new Map(model.screens.map((screen) => [screen.id, inFormat(screen, device)])), [model, device]);
  // The screen that goes away, kept while the next one comes in.
  const [leaving, setLeaving] = useState<{ screen: string; transition: Transition } | null>(null);
  const [shownScreen, setShownScreen] = useState(state.screen);
  if (state.screen !== shownScreen) {
    setShownScreen(state.screen);
    const cleared = !editing && screens.get(shownScreen)?.clears;
    if (cleared) setState((current) => ({ ...current, data: { ...current.data, [cleared]: [] } }));
    setLeaving(!editing && !state.overlay && state.transition && state.transition.type !== "INSTANT" ? { screen: shownScreen, transition: state.transition } : null);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), motionTime(leaving.transition) + 60);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  // How far down each screen was: « Retour » finds it there again.
  const scrolls = useRef(new Map<string, number>());
  const stateRef = useRef(state);
  stateRef.current = state;
  const tables = useMemo(() => allTables(model), [model]);
  const lasting = useMemo(() => new Set(model.lasting ?? []), [model]);
  // Passwords stay out of what is kept.
  const secrets = useMemo(() => {
    const names = new Set<string>();
    for (const screen of model.screens) walkNodes(screen.root, (node) => {
      const field = screen.behaviors.fields?.[node.id]?.field;
      if (field && isSecret(node)) names.add(field);
    });
    return names;
  }, [model]);
  useEffect(() => {
    if (!place) return;
    const timer = window.setTimeout(() => writeMemory(place, {
      data: state.data, vars: state.vars,
      fvars: Object.fromEntries(Object.entries(state.fvars).filter(([id]) => lasting.has(id))),
      typed: Object.fromEntries(Object.entries(state.typed).filter(([name]) => !secrets.has(name))),
    }), 150);
    return () => window.clearTimeout(timer);
  }, [place, lasting, secrets, state.data, state.vars, state.fvars, state.typed]);
  useFonts(model);

  const entities = useMemo(() => new Map(model.entities.map((entity) => [entity.name, entity])), [model]);

  useEffect(() => {
    // A new model (regenerated prototype): keep the screen when it still exists, restart the data.
    setState((current) => rememberedState(model, current.screen, undefined, editing, place));
  }, [model]);

  useEffect(() => {
    onScreenChange?.(state.screen);
  }, [state.screen, onScreenChange]);

  const inputSeen = useRef("");
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  /** A click that found something to press, until one knows whether the screen moved. */
  const pending = useRef<{ event: PlayerEvent; before: string; focus: Element | null; timer: number; acted: boolean } | null>(null);
  /** Everything the participant sees, to tell two moments apart. */
  const look = () => {
    const root = rootRef.current;
    return root ? [...root.children].filter((part) => !part.classList.contains("pl-leave")).map((part) => part.innerHTML).join("") + [...root.querySelectorAll<HTMLInputElement>("input, select, textarea")].map((field) => `${field.value}|${field.checked}`).join("\n") : "";
  };
  /** The click told as useful, or as without effect when the screen stayed the same. */
  const settle = (moved = false) => {
    const click = pending.current;
    if (!click) return;
    pending.current = null;
    window.clearTimeout(click.timer);
    const focus = document.activeElement;
    const typing = focus !== click.focus && Boolean(focus?.matches("input, select, textarea"));
    eventRef.current?.({ ...click.event, type: moved || click.acted || typing || look() !== click.before ? "click" : "miss" });
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  /** What happens next is told after the click that caused it. */
  const send = (event: PlayerEvent) => {
    settle(event.type === "screen" || event.type === "error");
    eventRef.current?.(event);
  };
  // Before the paint, so that a click still pending when the prototype closes is compared on the screen it was made on.
  useLayoutEffect(() => {
    // A link to a layer further down only scrolls.
    const scrolled = () => { if (pending.current) pending.current.acted = true; };
    document.addEventListener("scroll", scrolled, true);
    return () => {
      document.removeEventListener("scroll", scrolled, true);
      settleRef.current();
    };
  }, []);
  useEffect(() => {
    send({ type: "screen", screen: state.screen, ...(state.overlay ? { overlay: state.overlay } : {}) });
  }, [state.screen, state.overlay]);
  useEffect(() => {
    const id = stateRef.current.overlay ?? state.screen;
    const refused = Object.keys(state.errors[id] ?? {});
    if (!refused.length) return;
    let label = "";
    walkNodes(screens.get(id)?.root, (node) => { if (node.id === refused[0]) label = drawnLabel(node); });
    send({ type: "error", screen: id, node: refused[0], label });
  }, [state.errors]);

  /** Where the whole screen is, even when only a part of it shows on a phone. */
  const placeOf = (holder: HTMLElement, root: PNode | null | undefined) => {
    const area = rootRef.current;
    const drawn = screens.get(holder.dataset.plScreen ?? "");
    if (!area || !drawn || holder.closest("[data-overlay]")) return holder.getBoundingClientRect();
    const bar = holder.classList.contains("pl-bar");
    const frame = area.getBoundingClientRect();
    if (!height || root?.scroll) return frame;
    const tall = drawn.height * (frame.width / Math.max(area.offsetWidth, 1));
    const top = bar && holder.dataset.plSide === "bottom" ? frame.bottom - tall
      : bar ? frame.top : holder.querySelector("[data-pl-id]")?.getBoundingClientRect().top ?? frame.top;
    return new DOMRect(frame.left, top, frame.width, tall);
  };
  const placeRef = useRef<(holder: HTMLElement) => DOMRect>(() => new DOMRect());
  placeRef.current = (holder) => placeOf(holder, screens.get(holder.dataset.plScreen ?? "")?.root);
  /** User tests: where the participant clicks, and whether something answers there. */
  const recordClick = (target: EventTarget | null, point?: { x: number; y: number }, within?: PNode) => {
    if (!eventRef.current || !(target instanceof Element)) return;
    const holder = target.closest<HTMLElement>("[data-pl-screen]");
    const screen = holder?.dataset.plScreen ?? stateRef.current.screen;
    const control = target.closest<HTMLElement>(INTERACTIVE);
    const inside = control && holder?.contains(control) ? control : null;
    const id = (inside?.closest<HTMLElement>("[data-pl-id]") ?? target.closest<HTMLElement>("[data-pl-id]"))?.dataset.plId;
    let node: PNode | null = null as PNode | null;
    const root = screens.get(screen)?.root;
    if (id) walkNodes(root, (item) => { if (item.id === id) node = item; });
    // Beside everything: the name of the zone, not all the texts it holds.
    const spot = id === root?.id ? "" : node?.type === "text" ? drawnLabel(node) : node?.name ?? "";
    const box = holder && placeOf(holder, root);
    const answers = within ? true : inside ? inside.getAttribute("aria-disabled") !== "true" : !holder && Boolean(target.closest("[data-overlay]"));
    settle();
    const event: PlayerEvent = {
      type: answers ? "click" : "miss", screen, ...(within ? { node: within.id } : id ? { node: id } : {}),
      label: within ? drawnLabel(within) : holder ? (answers ? drawnLabel(node) || (inside?.getAttribute("aria-label") ?? "") : spot) : "Hors de la fenêtre ouverte",
      ...(box && point && box.width && box.height ? { x: (point.x - box.left) / box.width, y: Math.min(1, Math.max(0, (point.y - box.top) / box.height)) } : {}),
    };
    // A field takes the focus, and what a React component does inside its frame cannot be seen from here.
    const field = inside?.matches("input, select, textarea") || Boolean((inside ?? target).querySelector("iframe"));
    if (!answers || within || field) return eventRef.current(event);
    pending.current = { event, before: look(), focus: document.activeElement, acted: false, timer: window.setTimeout(() => settleRef.current(), 150) };
  };
  const recorders = onEvent && !editing ? {
    onClickCapture: (event: React.MouseEvent) => { if (event.detail > 0) recordClick(event.target, { x: event.clientX, y: event.clientY }); },
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.key !== "Enter" && event.key !== " ") || !target.matches(INTERACTIVE) || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const box = target.getBoundingClientRect();
      recordClick(target, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    },
  } : {};

  /** Where the named layers of the current screen are, for the smart animation. */
  const snapshot = useCallback(() => {
    const container = rootRef.current?.querySelector<HTMLElement>(":scope > .pl-anim");
    if (!container) return;
    const counts = new Map<string, number>();
    const rects = new Map<string, DOMRect>();
    container.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((element) => {
      const name = element.dataset.plName ?? "";
      if (!name || GENERIC_NAME.test(name)) return;
      counts.set(name, (counts.get(name) ?? 0) + 1);
      rects.set(name, element.getBoundingClientRect());
    });
    for (const [name, count] of counts) if (count > 1) rects.delete(name);
    const clicked = lastClick.current && container.contains(lastClick.current) && lastClick.current.dataset.plName
      ? { name: lastClick.current.dataset.plName, rect: lastClick.current.getBoundingClientRect() } : null;
    flip.current = { rects, clicked };
  }, []);

  const go = useCallback((target: string | null | undefined, options: { overlay?: boolean; transition?: Transition | null } = {}) => {
    const next = target ? screens.get(target) : undefined;
    if (!target || !next) return;
    const asOverlay = Boolean(options.overlay || next.overlay);
    if (options.transition === undefined) options = { ...options, transition: appTransition(model.settings?.transition) };
    if (options.transition?.type === "SMART_ANIMATE" && !asOverlay) snapshot();
    if (!asOverlay) scrolls.current.delete(target);
    setState((current) => {
      if (asOverlay) return current.overlay === target ? current : { ...current, overlay: target, transition: options.transition ?? null };
      if (current.screen === target) return current.overlay ? { ...current, overlay: null } : current;
      return { ...current, screen: target, overlay: null, failed: current.failed.filter((item) => item !== current.screen), history: [...current.history, current.screen], transition: options.transition ?? null };
    });
  }, [screens, model.settings?.transition, snapshot]);

  const back = useCallback(() => {
    const transition = appTransition(model.settings?.transition, true);
    if (transition?.type === "SMART_ANIMATE" && !stateRef.current.overlay) snapshot();
    setState((current) => {
      if (current.overlay) return { ...current, overlay: null };
      if (!current.history.length) return current;
      const history = current.history.slice(0, -1);
      return { ...current, screen: current.history[current.history.length - 1], history, transition };
    });
  }, [model.settings?.transition, snapshot]);

  /** A layer opened « while hovering / while pressing »: it closes when the pointer leaves. */
  const temporary = useRef<string | null>(null);
  /** Smart animation inside an instance that changes variant: where its named layers were. */
  const variantFlip = useRef<{ id: string; rects: Map<string, DOMRect>; transition: Transition } | null>(null);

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

  // Smart animation of an instance that changed variant: its layers of the same name move and resize.
  useLayoutEffect(() => {
    const before = variantFlip.current;
    variantFlip.current = null;
    const root = rootRef.current;
    if (!before || !root || editing) return;
    const element = root.querySelector<HTMLElement>(`[data-pl-id="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(before.id) : before.id}"]`);
    if (!element) return;
    const scale = root.getBoundingClientRect().width / Math.max(root.offsetWidth, 1) || 1;
    const after = namedRects(element);
    for (const [name, from] of before.rects) {
      const target = name === SELF ? element : [...element.querySelectorAll<HTMLElement>("[data-pl-name]")].find((item) => item.dataset.plName === name);
      if (target && after.has(name)) flipMove(target, from, scale, before.transition.duration || 300, before.transition.easing);
    }
  }, [state.variants, editing]);

  // Smart animation: the layers found on both screens move and resize from where they were.
  useLayoutEffect(() => {
    const before = flip.current;
    flip.current = null;
    if (!before || state.transition?.type !== "SMART_ANIMATE" || editing) return;
    const root = rootRef.current;
    const container = root?.querySelector<HTMLElement>(":scope > .pl-anim");
    if (!root || !container) return;
    const scale = root.getBoundingClientRect().width / Math.max(root.offsetWidth, 1) || 1;
    const seen = new Map<string, HTMLElement[]>();
    container.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((element) => {
      const name = element.dataset.plName ?? "";
      seen.set(name, [...(seen.get(name) ?? []), element]);
    });
    const duration = state.transition.duration || 420;
    const move = (element: HTMLElement, from: DOMRect) => {
      const to = element.getBoundingClientRect();
      if (!to.width || !to.height || typeof element.animate !== "function") return;
      const dx = (from.left - to.left) / scale;
      const dy = (from.top - to.top) / scale;
      const sx = from.width / to.width;
      const sy = from.height / to.height;
      element.animate(
        [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
        { duration, easing: state.transition?.easing ?? "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    };
    const moved = new Set<HTMLElement>();
    if (before.clicked) {
      const target = seen.get(before.clicked.name)?.[0];
      if (target) {
        move(target, before.clicked.rect);
        moved.add(target);
      }
    }
    for (const [name, rect] of before.rects) {
      const found = seen.get(name);
      if (found?.length === 1 && !moved.has(found[0]) && ![...moved].some((element) => element.contains(found[0]) || found[0].contains(element))) move(found[0], rect);
    }
  }, [state.screen, state.transition, editing]);

  useImperativeHandle(ref, () => ({
    goTo: (screenId: string) => {
      scrolls.current.delete(screenId);
      setState((current) => ({ ...current, screen: screenId, overlay: null, transition: null, history: [...current.history, current.screen] }));
    },
    reset: () => {
      scrolls.current.clear();
      if (place) writeMemory(place, null);
      setState(initialState(model, null, profile));
    },
    setVariable: (name: string, value: unknown) => setState((current) => ({ ...current, vars: { ...current.vars, [name]: value } })),
    variables: () => stateRef.current.vars,
    pointAt: (x: number, y: number) => {
      for (const element of document.elementsFromPoint(x, y)) {
        const holder = rootRef.current?.contains(element) ? element.closest<HTMLElement>("[data-pl-screen]") : null;
        const box = holder && placeRef.current(holder);
        if (!holder || !box?.width || !box.height) continue;
        return { screen: holder.dataset.plScreen!, x: Math.min(1, Math.max(0, (x - box.left) / box.width)), y: Math.min(1, Math.max(0, (y - box.top) / box.height)) };
      }
      return null;
    },
    boxOf: (screenId: string) => {
      const holder = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-screen]") ?? [])].find((item) => item.dataset.plScreen === screenId && !item.classList.contains("pl-bar"));
      return holder ? placeRef.current(holder) : null;
    },
  }), [model, profile, place]);

  // Loading scenario: every screen shows its skeleton for a moment.
  useEffect(() => {
    if (scenario !== "loading" || editing) return setLoading(false);
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 1200);
    return () => window.clearTimeout(timer);
  }, [scenario, editing, state.screen, state.overlay]);

  useEffect(() => {
    if (!alert) return;
    const timer = window.setTimeout(() => setAlert(null), 4000);
    return () => window.clearTimeout(timer);
  }, [alert]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** What the rules of a screen can speak of. */
  const ruleNames = useMemo(() => new Map<string, Names>(), [model]);
  const phone = Boolean(height) && !editing;
  const pull = usePull(phone && model.settings?.gestures !== false, model.theme.primary);

  // A test scenario shows the state of the screen drawn for it, when the tree has one
  // (« Mes demandes · vide » in the empty scenario), instead of emptying the screen itself.
  const scenarioState = (screen: Screen | undefined) => {
    if (!screen || editing) return screen;
    const card = (screen.state_of && screens.get(screen.state_of)) || screen;
    const stateFor = (kind: Scenario) => {
      const found = card.states?.find((item) => item.scenario === kind);
      return found && screens.get(found.id);
    };
    // The basket: its empty state while there is nothing in it, whatever the scenario; filled, the screen itself.
    const listed = Object.values(card.behaviors.lists ?? {}).map((list) => state.data[list.entity] ?? []);
    const none = listed.length > 0 && listed.every((records) => !records.length);
    if (none && stateFor("empty")) return stateFor("empty");
    if (screen !== card && screen === stateFor("empty") && scenario !== "empty" && Object.values(card.behaviors.lists ?? {}).some((list) => model.starts_empty?.includes(list.entity))) return card;
    // Refused by a special case of the button (« Mot de passe incorrect »).
    if (state.failed.includes(card.id) && stateFor("error")) return stateFor("error");
    if (scenario === "normal") return screen;
    // The « erreur » state shows once an action of the screen failed; « vide » and « chargement » at once.
    if (scenario === "error") return screen;
    const drawn = screen.states?.find((item) => item.scenario === scenario);
    return (drawn && screens.get(drawn.id)) || screen;
  };
  const mainScreen = scenarioState(screens.get(state.screen));
  const overlayScreen = state.overlay ? screens.get(state.overlay) : undefined;

  useEffect(() => {
    const delay = overlayScreen?.overlay?.auto_close;
    if (!delay || editing) return;
    const timer = window.setTimeout(() => setState((current) => (current.overlay === overlayScreen?.id ? { ...current, overlay: null } : current)), delay);
    return () => window.clearTimeout(timer);
  }, [overlayScreen, editing]);

  /** Everything that draws and runs one screen: the current one, or the one open over it. */
  const makeRenderer = (screen: Screen, over = false) => {
  const bars: Bar[] = [];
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
  const failing = scenario === "error" && !editing;
  const emptyData = scenario === "empty" && !editing;
  const propsOf = (nodeId: string): Record<string, string> => state.variants[variantKey(nodeId)] ?? nodesById.get(nodeId)?.node.component?.props ?? {};
  const chooseVariants = (changes: Record<string, Record<string, string>>) =>
    setState((current) => ({ ...current, variants: { ...current.variants, ...Object.fromEntries(Object.entries(changes).map(([id, props]) => [variantKey(id), props])) } }));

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
  // --- The data around the lists: « Prochain rendez-vous », search, chips, order ---------------------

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

  // --- Rules written in French ----------------------------------------------------------------------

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

  /** A layer of a list item that changes from one item to the next: the one of the matching item of the mockup. */
  const swapped = (node: PNode, ctx: RenderContext): PNode | null => {
    const choices = ctx.record?.swaps?.[node.id];
    if (!choices?.length || !ctx.record) return null;
    const index = originalIndex(ctx.record.record, ctx.record.originals ?? []);
    const id = choices[Math.min(index, choices.length - 1)];
    if (!id || id === node.id) return null;
    return nodesById.get(id)?.node ?? null;
  };
  /** Hidden by a Figma variable (« visible » bound to a variable that is false). */
  const hiddenByVariable = (node: PNode, ctx: RenderContext): boolean => digestSays(node.id) !== null ? !digestSays(node.id) : Boolean(node.vars?.visible && !variableValue(node.vars.visible, varsFor(ctx)));

  const reactionsOf = (node: PNode, trigger: ReactionTrigger): Reaction[] => (node.reactions ?? []).filter((reaction) => reaction.trigger === trigger);

  /** Hover, press, pointer enter / leave / down / up interactions of Figma. A variant change on hover
   * or press is drawn by the component states; the other actions run here. */
  const figmaHandlers = (node: PNode): Handlers => {
    if (editing || !node.reactions?.length) return {};
    const notOnlyChange = (reaction: Reaction) => reaction.actions.some((action) => action.kind !== "change");
    const hover = reactionsOf(node, "hover").filter(notOnlyChange);
    const press = reactionsOf(node, "press").filter(notOnlyChange);
    const enter = reactionsOf(node, "enter");
    const leave = reactionsOf(node, "leave");
    const down = reactionsOf(node, "down");
    const up = reactionsOf(node, "up");
    const run = (list: Reaction[], isTemporary = false) => {
      for (const reaction of list) {
        const start = () => runFigma(reaction.actions, node, screen.id, { temporary: isTemporary });
        if (reaction.delay && !isTemporary) window.setTimeout(start, reaction.delay);
        else start();
      }
    };
    const handlers: Handlers = {};
    const drag = reactionsOf(node, "drag");
    if (drag.length) {
      // « On drag »: a swipe of at least 24 px runs the actions (a carousel, a card swiped away).
      handlers.onPointerDown = ((event: React.PointerEvent) => { dragStart.current = { x: event.clientX, y: event.clientY, id: node.id }; }) as Handlers[string];
      handlers.onPointerUp = ((event: React.PointerEvent) => {
        const start = dragStart.current;
        dragStart.current = null;
        if (start && start.id === node.id && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 24) run(drag);
      }) as Handlers[string];
    }
    if (hover.length || enter.length) handlers.onMouseEnter = () => { run(hover, true); run(enter); };
    if (hover.length || leave.length) handlers.onMouseLeave = () => { if (hover.length) closeTemporary(); run(leave); };
    if (press.length || down.length) handlers.onMouseDown = () => { run(press, true); run(down); };
    if (press.length || up.length) handlers.onMouseUp = () => { if (press.length) closeTemporary(); run(up); };
    return handlers;
  };

  /** A carousel dragged with the mouse (on a phone, the finger already scrolls it). */
  const carouselHandlers = (node: PNode): Handlers => {
    if (editing || !node.hscroll) return {};
    const end = () => {
      const pan = panning.current;
      if (!pan) return;
      pan.el.style.scrollSnapType = pan.snap;
      pan.el.style.scrollBehavior = pan.behavior;
      window.setTimeout(() => { if (panning.current === pan) panning.current = null; }, 0);
    };
    return {
      onPointerDown: ((event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "mouse") return;
        const el = event.currentTarget;
        panning.current = { el, x: event.clientX, left: el.scrollLeft, moved: false, snap: el.style.scrollSnapType, behavior: el.style.scrollBehavior };
      }) as Handlers[string],
      onPointerMove: ((event: React.PointerEvent<HTMLElement>) => {
        const pan = panning.current;
        if (!pan || pan.el !== event.currentTarget || !(event.buttons & 1)) return;
        const dx = event.clientX - pan.x;
        if (!pan.moved && Math.abs(dx) > 4) {
          pan.moved = true;
          pan.el.style.scrollSnapType = "none";
          pan.el.style.scrollBehavior = "auto";
        }
        if (pan.moved) pan.el.scrollLeft = pan.left - dx;
      }) as Handlers[string],
      onPointerUp: end as Handlers[string],
      onPointerLeave: end as Handlers[string],
      // A drag is not a click on the card under the pointer.
      onClickCapture: ((event: React.MouseEvent) => {
        if (panning.current?.moved) {
          event.stopPropagation();
          event.preventDefault();
        }
      }) as Handlers[string],
    };
  };

  /** Moves a record to a place in a list of the screen: the same list (new order) or another one,
   * of the same object or not (a card moved from « À faire » to « En cours »). */
  function moveRecord(toList: string, index: number) {
    const from = dragged.current;
    dragged.current = null;
    setDropAt(null);
    const target = behaviors.lists?.[toList];
    if (!from || !target) return;
    const visible = listRecords(target).filter((record) => !(record.id === from.id && from.entity === target.entity));
    const before = visible[index];
    setState((current) => {
      const source = current.data[from.entity] ?? [];
      const moving = source.find((record) => record.id === from.id);
      if (!moving) return current;
      const data = { ...current.data, [from.entity]: source.filter((record) => record.id !== from.id) };
      const destination = [...(data[target.entity] ?? [])];
      const record = target.entity !== from.entity && destination.some((item) => item.id === moving.id) ? { ...moving, id: `${moving.id}_${Date.now().toString(36)}` } : moving;
      const at = before ? destination.findIndex((item) => item.id === before.id) : -1;
      destination.splice(at >= 0 ? at : destination.length, 0, record);
      return { ...current, data: { ...data, [target.entity]: destination } };
    });
  }

  const dropIndex = (event: React.DragEvent<HTMLElement>, index: number, vertical: boolean) => {
    const box = event.currentTarget.getBoundingClientRect();
    const after = vertical ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2;
    return after ? index + 1 : index;
  };

  /** A list item that can be dragged, and a place where another one can be dropped. */
  /** Where a finger is: the item it is over (before or after it), or the list under it. */
  const dropUnder = (x: number, y: number): { list: string; index: number } | null => {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    const item = element?.closest<HTMLElement>("[data-pl-drag-list]");
    if (item) {
      const box = item.getBoundingClientRect();
      const vertical = item.dataset.plDragVertical === "1";
      const after = vertical ? y > box.top + box.height / 2 : x > box.left + box.width / 2;
      return { list: item.dataset.plDragList ?? "", index: Number(item.dataset.plDragIndex ?? 0) + (after ? 1 : 0) };
    }
    const list = element?.closest<HTMLElement>("[data-pl-drop-list]");
    return list ? { list: list.dataset.plDropList ?? "", index: Number(list.dataset.plDropCount ?? 0) } : null;
  };

  /** Drag with the finger (phones, tablets): press and hold, then move. A quick swipe still scrolls. */
  const touchDrag = (event: React.PointerEvent<HTMLElement>, entity: string, id: string, list: string) => {
    if (event.pointerType === "mouse") return;
    const element = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    let active = false;
    const blockScroll = (touch: TouchEvent) => { if (active) touch.preventDefault(); };
    const finish = (drop: boolean) => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", blockScroll);
      if (!active) return;
      element.style.transform = "";
      element.style.transition = "";
      element.style.boxShadow = "";
      element.style.pointerEvents = "";
      element.style.zIndex = "";
      touchDragged.current = true;
      window.setTimeout(() => { touchDragged.current = false; }, 400);
      const target = dropRef.current;
      dropRef.current = null;
      if (drop && target) {
        const listId = target.list;
        // The same move as with the mouse.
        movers.current.get(listId)?.(listId, target.index);
      } else {
        dragged.current = null;
        setDropAt(null);
      }
    };
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== event.pointerId) return;
      const dx = moving.clientX - start.x;
      const dy = moving.clientY - start.y;
      if (!active) {
        if (Math.hypot(dx, dy) > 8) finish(false);  // a swipe: the page scrolls
        return;
      }
      element.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
      const target = dropUnder(moving.clientX, moving.clientY);
      dropRef.current = target;
      setDropAt((current) => (current?.list === target?.list && current?.index === target?.index ? current : target));
    };
    const up = (lifted: PointerEvent) => { if (lifted.pointerId === event.pointerId) finish(true); };
    const cancel = () => finish(false);
    const timer = window.setTimeout(() => {
      active = true;
      dragged.current = { entity, id, list };
      element.style.transition = "none";
      element.style.boxShadow = "0 12px 28px rgba(16, 24, 40, 0.25)";
      element.style.pointerEvents = "none";
      element.style.zIndex = "50";
      element.style.transform = "scale(1.03)";
      navigator.vibrate?.(15);
    }, 250);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", blockScroll, { passive: false });
  };

  const itemDragHandlers = (ctx: RenderContext): Handlers => {
    const drag = ctx.record?.drag;
    if (editing || !drag || !ctx.record) return {};
    const { entity, record } = ctx.record;
    return {
      onPointerDown: ((event: React.PointerEvent<HTMLElement>) => touchDrag(event, entity, record.id, drag.list)) as Handlers[string],
      // The long press of a phone opens no menu on an item that can be dragged.
      onContextMenu: ((event: React.MouseEvent) => event.preventDefault()) as Handlers[string],
      onClickCapture: ((event: React.MouseEvent) => {
        if (touchDragged.current) {
          event.stopPropagation();
          event.preventDefault();
        }
      }) as Handlers[string],
      onDragStart: ((event: React.DragEvent) => {
        event.stopPropagation();
        dragged.current = { entity, id: record.id, list: drag.list };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", record.id);
      }) as Handlers[string],
      onDragEnd: (() => { dragged.current = null; setDropAt(null); }) as Handlers[string],
      onDragOver: ((event: React.DragEvent<HTMLElement>) => {
        if (!dragged.current) return;
        event.preventDefault();
        event.stopPropagation();
        const index = dropIndex(event, drag.index, drag.vertical);
        if (dropAt?.list !== drag.list || dropAt.index !== index) setDropAt({ list: drag.list, index });
      }) as Handlers[string],
      onDrop: ((event: React.DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        moveRecord(drag.list, dropIndex(event, drag.index, drag.vertical));
      }) as Handlers[string],
    };
  };

  /** The list itself takes a drop below its items (and an empty column of a kanban). */
  const listDropHandlers = (node: PNode, count: number): Handlers => {
    if (editing || !behaviors.lists?.[node.id]?.sortable) return {};
    return {
      onDragOver: ((event: React.DragEvent) => {
        if (!dragged.current) return;
        event.preventDefault();
        if (dropAt?.list !== node.id || dropAt.index !== count) setDropAt({ list: node.id, index: count });
      }) as Handlers[string],
      onDrop: ((event: React.DragEvent) => {
        event.preventDefault();
        moveRecord(node.id, count);
      }) as Handlers[string],
    };
  };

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

  // --- Actions -----------------------------------------------------------------------------

  /** The value of a field: typed on this screen, else typed in a field of the same name before. */
  const fieldValue = (nodeId: string, form: Record<string, string | boolean>, typed: Record<string, string>, rule = screen.behaviors.fields?.[nodeId]): string => {
    if (form[nodeId] !== undefined) return String(form[nodeId]);
    return rule?.field ? typed[rule.field] ?? "" : "";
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

  const runAction = (action: Action, record?: DataRecord, nodeId?: string) => {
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
        data: next,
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
    if (action?.type !== "submit") {
      const ruled = followRules(node.id, ctx.record ?? ctx.row);
      if (ruled.back) return back();
      if (ruled.stop) return;
      if (ruled.target) {
        // What the click changes still happens; only the way is another one.
        if (action && !["navigate", "back"].includes(action.type)) return runAction({ ...action, target: ruled.target, branches: undefined }, ctx.record?.record, node.id);
        const changes = (actions: FigmaAction[]): FigmaAction[] => actions.flatMap((item) => (item.kind === "if" ? [{ ...item, blocks: item.blocks?.map((block) => ({ ...block, actions: changes(block.actions) })) }] : ["setvar", "setmode", "change"].includes(item.kind) ? [item] : []));
        if (!action) runFigma(changes(reactionsOf(node, "click").flatMap((reaction) => reaction.actions)), node, screen.id, ctx.row ? { row: ctx.row } : {});
        return go(ruled.target);
      }
    }
    if (action) return runAction(action, ctx.record?.record, node.id);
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

  // --- Rendering ---------------------------------------------------------------------------------

  const behaviors = screen.behaviors;
  for (const listId of Object.keys(behaviors.lists ?? {})) movers.current.set(listId, (toList, index) => moveRecord(toList, index));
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

  const screenInvalid = Object.entries(behaviors.fields ?? {}).some(([nodeId, rule]) => validate(fieldValue(nodeId, values, state.typed, rule), rule) !== null);

  const editOutline = (id: string): CSSProperties =>
    selected === id
      ? { outline: `2px solid ${SELECTED}`, outlineOffset: 2 }
      : editHover === id
        ? { outline: `1px dashed ${SELECTED}`, outlineOffset: 2 }
        : {};

  const editHandlers = (target: PNode) => ({
    "data-pl-target": target.id,
    onClick: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      onSelect?.(target);
    },
    onMouseOver: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      setEditHover(target.id);
    },
  });

  const editRootHandlers = {
    onClick: () => onSelect?.(null),
    onMouseOver: () => setEditHover(null),
  };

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

  const renderText = (original: PNode, ctx: RenderContext): ReactNode => {
    const other = swapped(original, ctx);
    if (other) return renderText(other, { ...ctx, record: ctx.record ? { ...ctx.record, swaps: undefined } : undefined });
    if (hiddenByVariable(original, ctx)) {
      if (!editing || asDrawn) return null;
      original = { ...original, style: { ...original.style, opacity: "0.35" } };
    }
    let node = original;
    if (node.vars?.color) {
      const color = variableValue(node.vars.color, varsFor(ctx));
      if (typeof color === "string") node = { ...node, style: { ...node.style, color } };
    }
    const shown = visible(behaviors.visibility?.[node.id], ctx);
    if (!shown && !editing) return null;
    const text = textOf(node, ctx);
    if (ctx.input && ctx.input.input?.valueText === node.id) {
      const inputNode = ctx.input;
      const rule = behaviors.fields?.[inputNode.id];
      const style: CSSProperties = { ...(node.style as CSSProperties), color: theme.text, ["--pl-ph" as string]: node.style.color ?? "#98A2B3", minWidth: 0 };
      if (!node.style.width && !node.style.flex) style.width = "100%";
      const common = {
        className: "pl-input",
        style,
        value: fieldValue(inputNode.id, values, state.typed),
        placeholder: inputNode.input?.placeholder ?? "",
        "aria-label": inputNode.input?.label || inputNode.name,
        "aria-invalid": Boolean(errors[inputNode.id]),
        onChange: (event: { target: { value: string } }) => setValue(inputNode.id, event.target.value),
        onFocus: () => setFocused(inputNode.id),
        onBlur: () => {
          setFocused((current) => (current === inputNode.id ? null : current));
          checkOnBlur(inputNode.id);
        },
        readOnly: editing,
        tabIndex: editing ? -1 : undefined,
      };
      if (inputNode.input?.multiline || rule?.format === "long_text") return <textarea key={ctx.key + node.id} rows={3} {...common} />;
      if (rule?.format === "select" && rule.options?.length) {
        // A real drop-down list: its choices set in Properties, or the values of a data column of the same name.
        return (
          <select key={ctx.key + node.id} {...common} style={{ ...style, appearance: "none", cursor: "pointer", color: common.value ? theme.text : (node.style.color ?? "#98A2B3") }}>
            <option value="">{inputNode.input?.placeholder || "Choisir…"}</option>
            {rule.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        );
      }
      const secret = isSecret(inputNode);
      const type = secret && !revealed[inputNode.id] ? "password" : rule?.format === "email" ? "email" : rule?.format === "date" ? "date" : rule?.format === "phone" ? "tel" : "text";
      const field = <input key={ctx.key + node.id} type={type} inputMode={rule?.format === "number" ? "decimal" : undefined} {...common} />;
      if (!secret || editing || eyeOf(inputNode).size) return field;
      // No eye drawn in the mockup: one is added, to show the password in clear.
      return [
        field,
        <button key={ctx.key + node.id + ":eye"} type="button" aria-label={revealed[inputNode.id] ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          onClick={(event) => { event.stopPropagation(); setRevealed((current) => ({ ...current, [inputNode.id]: !current[inputNode.id] })); }}
          style={{ border: 0, background: "transparent", padding: 2, margin: "-6px 0 -6px 4px", cursor: "pointer", color: node.style.color ?? "#667085", flexShrink: 0, display: "flex",
            // Without auto layout, the field does not place it at its end.
            ...(node.style.position === "absolute" ? { position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)" } : {}) }}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
            {revealed[inputNode.id] ? null : <path d="M4 4l16 16" />}
          </svg>
        </button>,
      ];
    }
    const content: ReactNode =
      node.spans && text === node.text
        ? node.spans.map((span, index) => (span.style ? <span key={index} style={span.style as CSSProperties}>{span.text}</span> : span.text))
        : text;
    if (editing) {
      const target = ctx.selectTarget ?? node;
      return (
        <div key={ctx.key + node.id} className="pl-text" data-pl-id={node.id} style={{ ...(node.style as CSSProperties), ...editOutline(node.id), ...(shown ? {} : { opacity: 0.35 }) }} {...editHandlers(target)}>
          {content}
        </div>
      );
    }
    if (isClickable(node, ctx) && !ctx.inControl) {
      // A text link (« Mot de passe oublié ? », « Annuler »), a filter written as text.
      const active = filterNodes.has(node.id) && values[node.id];
      return (
        <div
          key={ctx.key + node.id}
          className="pl-text pl-click"
          data-pl-id={node.id}
          style={{ ...(node.style as CSSProperties), ...(active ? { textDecoration: "underline", textUnderlineOffset: 4 } : {}) }}
          role="button"
          tabIndex={0}
          aria-pressed={filterNodes.has(node.id) ? Boolean(values[node.id]) : undefined}
          onClick={(event) => {
            event.stopPropagation();
            onClickNode(node, ctx);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              onClickNode(node, ctx);
            }
          }}
        >
          {content}
        </div>
      );
    }
    return (
      <div key={ctx.key + node.id} className="pl-text" style={node.style as CSSProperties} data-pl-name={node.name} data-pl-id={node.id} {...figmaHandlers(node)}>
        {content}
      </div>
    );
  };

  const noResult = (key: string): ReactNode => (
    <div key={key + ":none"} role="status" style={{ color: "#667085", fontSize: 14, fontFamily: theme.font, padding: "16px 0", textAlign: "center", alignSelf: "stretch" }}>Aucun résultat</div>
  );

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
      if (!editing && (asked.search.trim() || asked.chip) && !tableRecords(node.id, table).length) return [noResult(key)];
      return records.filter((record) => mixed || !isMade(record)).map(draw);
    });
  };

  const renderNode = (original: PNode, ctx: RenderContext): ReactNode => {
    if (original.layout_hidden) {
      // Hidden in ProtoLab: left out in test; in the editor, faded so that it can be shown again.
      if (!editing || asDrawn) return null;
      original = { ...original, layout_hidden: false, style: { ...original.style, opacity: "0.3", outline: "1.5px dashed #98A2B3" } };
    }
    // A layer fixed while the screen scrolls: a hidden copy keeps its place, the layer is drawn above.
    // So is the menu at the bottom of a phone screen, in test: it does not move from a screen to the next.
    const pinned = original.fixed && (screen.root?.scroll || (!editing && !over)) ? original.fixed : !editing && !over ? original.dock : undefined;
    if (pinned && !ctx.inFixed && !ctx.record) {
      const key = ctx.key + original.id;
      const placed: PNode = { ...original, style: { ...original.style, position: "relative", width: "100%", height: "100%", margin: "0" } };
      delete placed.style.left;
      delete placed.style.top;
      delete placed.style.right;
      delete placed.style.bottom;
      const top = parseFloat(pinned.top);
      const below = screen.height - top - parseFloat(pinned.height);
      const bottom = below < top;
      bars.push({
        key, name: original.name.trim().toLowerCase(), bottom, height: pinned.height,
        style: { position: "absolute", left: pinned.left, width: pinned.width, height: pinned.height, ...(bottom ? { bottom: below } : { top }) },
        node: renderNode(placed, { ...ctx, inFixed: true }),
      });
      // Out of the flow, it takes no place: nothing to keep.
      if (original.style.position === "absolute") return null;
      return <div key={key + ":spacer"} aria-hidden style={{ ...(original.style as CSSProperties), visibility: "hidden" }} />;
    }
    const other = swapped(original, ctx);
    if (other) return renderNode(other, { ...ctx, record: ctx.record ? { ...ctx.record, swaps: undefined } : undefined });
    if (original.type === "text") return renderText(original, ctx);
    if (hiddenByVariable(original, ctx)) {
      // Not shown at the start of the prototype: faded in the editor, where it can still be linked.
      if (!editing || asDrawn) return null;
      original = { ...original, style: { ...original.style, opacity: "0.35" } };
    }
    if (original.vars?.fill) {
      const fill = variableValue(original.vars.fill, varsFor(ctx));
      if (typeof fill === "string") original = { ...original, style: { ...original.style, backgroundColor: fill, background: fill } };
    }
    const shown = visible(behaviors.visibility?.[original.id], ctx);
    if (!shown && !editing) return null;
    const chip = chipOf.get(original.id);
    if (chip?.chips.active) {
      const on = chipNow(chip.list).node === original.id;
      const drawnOn = chip.chips.active === original.id;
      const model = on === drawnOn ? undefined : nodesById.get(on ? chip.chips.active : chip.chips.options.find((option) => option.node !== chip.chips.active)!.node)?.node;
      if (model) original = dressed(original, model);
    }
    let node = original;
    // Component states: the instance is drawn with another variant of its set when there is one.
    const setKey = node.component?.setKey;
    const setVariants = setKey ? model.variants?.[setKey] : undefined;
    const action = behaviors.actions?.[node.id];
    const disabled = Boolean(!editing && action?.disabled_until_valid && screenInvalid);
    const fieldError = node.role === "input" && !ctx.record ? errors[node.id] ?? null : null;
    let variantUsed = false;
    let usedMessage = false;
    // A variant chosen by a click (accordion, tab, switch).
    const chosen = setVariants && !ctx.record ? state.variants[variantKey(node.id)] : undefined;
    if (setVariants && chosen && node.component && !sameProps(chosen, node.component.props)) {
      const variant = setVariants.find((item) => sameProps(item.props, chosen));
      if (variant) {
        node = adaptVariant(variant, node, null, { variantHeight: true }).node;
        variantUsed = true;
      }
    }
    const setting = settingOf(original);
    let lookState: string | null = chosen && setting?.click && sameProps(chosen, setting.states[setting.click]?.props ?? {}) ? setting.click : null;
    const hoverChange = node.change?.hover ?? (setting?.hover ? setting.states[setting.hover]?.props ?? undefined : undefined);
    if (setVariants && hoverChange && hovered === node.id && !editing) {
      const variant = setVariants.find((item) => sameProps(item.props, hoverChange));
      if (variant) {
        node = adaptVariant(variant, node, null).node;
        variantUsed = true;
        lookState = setting?.hover ?? "hover";
      }
    } else if (setVariants && node.type === "box") {
      const interaction: InteractionState | null = disabled ? "disabled" : fieldError ? "error" : focused === node.id ? "focus" : hovered === node.id && !editing && !node.change?.hover ? "hover" : null;
      const checked = node.role === "checkbox" || filterNodes.has(node.id) ? Boolean(values[node.id]) : null;
      // The states set in ProtoLab first: the variant chosen once for every instance.
      const situation = { disabled, error: Boolean(fieldError), pressed: pressed === node.id && !editing, focus: focused === node.id, checked: Boolean(checked), hover: hovered === node.id && !editing };
      const candidates = busy === node.id ? ["loading", ...candidateStates(situation)] : candidateStates(situation);
      const mapped = setting ? candidates.find((id) => setting.states[id]?.props) : undefined;
      const mappedVariant = mapped ? setVariants.find((item) => sameProps(item.props, setting!.states[mapped]!.props!)) : undefined;
      const variant = mappedVariant ?? (interaction || checked !== null ? findVariant(setVariants, node.component?.props ?? {}, interaction, checked) : null);
      if (variant) {
        const adapted = adaptVariant(variant, node, fieldError);
        node = adapted.node;
        usedMessage = adapted.usedMessage;
        variantUsed = true;
        lookState = mapped ?? interaction ?? (checked ? "checked" : null);
      }
    }
    if (setting && !editing && !lookState) {
      // A state without its own variant can still have its own look (a darker background on hover).
      const situation = { disabled, error: Boolean(fieldError), pressed: pressed === node.id, focus: focused === node.id, checked: false, hover: hovered === node.id };
      lookState = candidateStates(situation).find((id) => setting.states[id]?.style) ?? null;
    }
    if (setting) node = applyLook(node, setting, lookState, pressed === node.id && !editing && !setting.states.pressed?.props);
    let style: CSSProperties = { ...(node.style as CSSProperties) };
    const key = ctx.key + node.id;
    if (!shown) style.opacity = 0.35;
    // The spinner shows even with a « Chargement » variant: the label kept from the instance can make it look the same.
    const loadingHere = busy === node.id;
    if (chip && !chip.chips.active && chipNow(chip.list).node === node.id) style.boxShadow = `inset 0 0 0 2px ${theme.primary}`;
    if (filterNodes.has(node.id) && values[node.id] && !variantUsed) style.boxShadow = `inset 0 0 0 2px ${theme.primary}`;

    if (node.type === "svg") {
      if (!editing && ctx.input && isSecret(ctx.input) && eyeOf(ctx.input).has(node.id)) {
        // The eye drawn in the mockup shows the password in clear.
        const inputId = ctx.input.id;
        return (
          <svg key={key} style={{ ...style, cursor: "pointer" }} viewBox={node.viewBox} preserveAspectRatio="none" role="button"
            aria-label={revealed[inputId] ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            onClick={(event) => { event.stopPropagation(); setRevealed((current) => ({ ...current, [inputId]: !current[inputId] })); }}>
            {(node.paths ?? []).map((path, index) => (
              <path key={index} d={path.d} fill={path.fill ?? "none"} fillRule={path.rule === "evenodd" ? "evenodd" : "nonzero"} />
            ))}
          </svg>
        );
      }
      return (
        <svg key={key} style={style} viewBox={node.viewBox} preserveAspectRatio="none" aria-hidden>
          {(node.paths ?? []).map((path, index) => (
            <path key={index} d={path.d} fill={path.fill ?? "none"} fillRule={path.rule === "evenodd" ? "evenodd" : "nonzero"} />
          ))}
        </svg>
      );
    }

    let childCtx: RenderContext = ctx.record?.isRoot ? { ...ctx, record: { ...ctx.record, isRoot: false } } : ctx;
    const selectable = node.component || node.react || original.react || node.role || node.nav || action || behaviors.lists?.[node.id] || behaviors.visibility?.[node.id] ? node : undefined;
    const selectTarget = selectable ?? ctx.selectTarget ?? node;
    if (selectable) childCtx = { ...childCtx, selectTarget: selectable };
    const digest = digestShown.get(node.id);
    if (digest) childCtx = { ...childCtx, digest: { entity: digests[node.id].entity, id: digest.id } };
    let className: string | undefined = node.image ? "pl-img" : undefined;
    const extra: ReactNode[] = [];
    const sorted = sorterOf.get(node.id);
    if (sorted) {
      // The list of a real app, laid over the drawing.
      const sort = state.asked[`${screen.id}:${sorted}`]?.sort;
      if (!style.position) style.position = "relative";
      extra.push(
        <select key={key + ":sort"} aria-label="Trier" value={sort ? `${sort.field}|${sort.order}` : ""} onClick={(event) => event.stopPropagation()}
          onChange={(event) => { const [field, order] = event.target.value.split("|"); ask(sorted, { sort: field ? { field, order: order as "asc" | "desc" } : null }); }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", fontSize: 16 }}>
          <option value="">Comme au départ</option>
          {orders(entities.get(entityOf(sorted)), state.data[entityOf(sorted)] ?? []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>,
      );
    }
    if (node.role === "upload" && values[node.id]) {
      extra.push(
        <div key={key + ":file"} style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "stretch", marginTop: 6, font: `500 13px ${theme.font}`, color: theme.text }}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke={theme.primary} strokeWidth="2" strokeLinecap="round"><path d="M21 12.5l-8.6 8.6a5 5 0 01-7.1-7.1l9.2-9.2a3.3 3.3 0 014.7 4.7l-9.2 9.2a1.7 1.7 0 01-2.4-2.4l8.5-8.5" /></svg>
          {String(values[node.id])}
        </div>,
      );
    }
    if (node.role === "slider" && !editing) {
      // A real slider, in the colour of the prototype; its value is kept like a typed one.
      const value = values[node.id] !== undefined ? Number(values[node.id]) : 50;
      return (
        <div key={key} style={{ ...style, display: "flex", alignItems: "center" }} data-pl-id={original.id}>
          <input type="range" min={0} max={100} value={value} aria-label={node.name} onChange={(event) => setValue(node.id, event.target.value)}
            style={{ width: "100%", accentColor: theme.primary, cursor: "pointer" }} />
        </div>
      );
    }

    if (node.role === "input" && !ctx.inControl && !ctx.record) {
      childCtx = { ...childCtx, input: node, inputVariant: variantUsed, inControl: true };
      const error = usedMessage ? null : errors[node.id];
      // A field that is only its box: the message goes under it, not beside what is typed.
      const alone = node.input?.box === node.id;
      if (alone) {
        className = "pl-field";
        if (error) {
          if (!variantUsed) style.boxShadow = `inset 0 0 0 1.5px ${theme.danger}`;
          if (!style.position) style.position = "relative";
          delete style.overflow;
        }
      }
      if (error) {
        if (style.height && !alone) {
          style.minHeight = style.height;
          delete style.height;
        }
        extra.push(
          <div key={key + ":error"} role="alert" style={{ color: theme.danger, fontSize: 13, lineHeight: "18px", fontFamily: theme.font, alignSelf: "stretch", marginTop: 2, ...(alone ? { position: "absolute", left: 0, top: "100%", whiteSpace: "nowrap", zIndex: 1 } : {}) }}>
            {error}
          </div>,
        );
      }
    }
    if (ctx.input && ctx.input.input?.box === node.id) {
      className = "pl-field";
      if (errors[ctx.input.id] && !ctx.inputVariant) style = { ...style, boxShadow: `inset 0 0 0 1.5px ${theme.danger}` };
    }
    if (node.role === "checkbox" && values[node.id] && !variantUsed) {
      if (!style.position) style.position = "relative";
      extra.push(
        <svg key={key + ":check"} viewBox="0 0 24 24" aria-hidden style={{ position: "absolute", left: 2, top: "50%", width: 18, height: 18, transform: "translateY(-50%)" }}>
          <rect x="1" y="1" width="22" height="22" rx="5" fill={theme.primary} />
          <path d="M6 12.5l4 4 8-9" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>,
      );
    }
    const image = typeof node.image === "object" ? node.image : null;
    const picture = behaviors.pictures?.[node.id];
    const followed = picture && chosenRecord(picture.entity);
    const imageRef = (ctx.record?.photo?.includes(node.id) && (ctx.record.record._photo as string | undefined)) || (followed && picture.refs[originalIndex(followed, picture.originals)]) || image?.ref;
    const imageUrl = imageRef ? model.images?.[imageRef] : undefined;
    if (imageUrl) {
      const layer = `url("${imageUrl}")`;
      style.backgroundImage = typeof style.backgroundImage === "string" && style.backgroundImage.includes(IMAGE_PLACEHOLDER) ? style.backgroundImage.replace(IMAGE_PLACEHOLDER, layer) : layer;
      if (style.backgroundColor === "#D0D5DD") delete style.backgroundColor;
      style.backgroundSize = image!.scale === "tile" ? "auto" : image!.scale;
      style.backgroundPosition = "center";
      style.backgroundRepeat = image!.scale === "tile" ? "repeat" : "no-repeat";
    } else if (node.image) {
      if (!style.position) style.position = "relative";
      extra.push(
        <svg key={key + ":image"} viewBox="0 0 24 24" aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: 28, height: 28, transform: "translate(-50%, -50%)", opacity: 0.55 }}>
          <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="#475467" strokeWidth="1.6" />
          <circle cx="9" cy="10" r="1.8" fill="#475467" />
          <path d="M4 18l5.5-5.5 4 4 3-3L20 17" fill="none" stroke="#475467" strokeWidth="1.6" />
        </svg>,
      );
    }

    // A list bound to the data: the first item is the template, repeated for each record.
    const list = !ctx.record ? behaviors.lists?.[node.id] : undefined;
    const table = !ctx.record && !ctx.row ? behaviors.tables?.[node.id] : undefined;
    let children: ReactNode[];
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
          if (!records.length && (asked?.search.trim() || asked?.chip || (list.search && String(values[list.search] ?? "").trim()))) children.push(noResult(key));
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
      const grown = pushes.reduce((sum, push) => sum + push.by, 0);
      if (grown && node.id === screen.root?.id) style = { ...style, minHeight: `${(parseFloat(String(style.minHeight)) || 0) + grown}px` };
    }

    const bundle = model.react;
    const drawn = original.react && bundle?.components[original.react.component] ? original.react : null;
    if (drawn && bundle) {
      // Drawn by a React component: the layers of the mockup are shown until it is there, or if it fails.
      const place: CSSProperties = {};
      const inner: CSSProperties = { ...style, width: "100%" };
      for (const property of PLACE) {
        if (style[property] === undefined) continue;
        (place as Record<string, unknown>)[property] = style[property];
        if (property !== "width") delete inner[property];
      }
      if (inner.position === undefined) inner.position = "relative";
      const tall = !drawn.link && style.height !== undefined;
      if (tall) place.height = style.height;
      const error = original.role === "input" && !ctx.record ? errors[original.id] : undefined;
      const fallback = <div style={inner}>{children}{error ? null : extra}</div>;
      const checked = original.role === "checkbox" || filterNodes.has(original.id) ? Boolean(values[original.id]) : null;
      const instance = chosen ?? original.component?.props ?? {};
      const interaction: InteractionState | null = disabled ? "disabled" : error ? "error" : null;
      const shownProps = (setVariants && targetProps(setVariants, instance, interaction, checked)) || instance;
      const props = { ...reactProps(original, shownProps, ctx) };
      const flags = bundle.components[drawn.component].flags;
      const flag = (names: string[], on: boolean) => { const name = names.find((item) => flags.includes(item)); if (name && on) props[name] = true; };
      flag(["disabled", "isDisabled"], disabled);
      flag(["loading", "isLoading"], busy === original.id);
      flag(["error", "invalid", "hasError", "isInvalid"], Boolean(error));
      if (checked !== null) flag(["checked", "isChecked", "selected", "isSelected", "active"], checked);
      const inside: PNode[] = [];
      for (const child of original.children ?? []) walkNodes(child, (item) => { if (isClickable(item, childCtx)) inside.push(item); });
      const stretched = style.width !== undefined || style.flex !== undefined || style.flexGrow !== undefined || style.alignSelf === "stretch" || (style.left !== undefined && style.right !== undefined);
      style = place;
      extra.length = 0;
      if (error) {
        extra.push(<div key={key + ":error"} role="alert" style={{ color: theme.danger, fontSize: 13, lineHeight: "18px", fontFamily: theme.font, marginTop: 2 }}>{error}</div>);
      }
      children = [
        <Suspense key={key + ":react"} fallback={fallback}>
          <ReactFrame
            bundle={bundle} component={drawn.component} props={props} font={theme.font} still={editing} hug={!stretched} tall={tall} fallback={fallback}
            value={original.role === "input" && !ctx.record ? fieldValue(original.id, values, state.typed) || undefined : undefined}
            secret={original.role === "input" && isSecret(original)}
            onInput={original.role === "input" && !ctx.record ? (value) => setValue(original.id, value) : undefined}
            onBlur={original.role === "input" && !ctx.record ? () => checkOnBlur(original.id) : undefined}
            onClick={(click: FrameClick, element) => {
              const wanted = norm(click.label);
              const target = wanted ? inside.find((item) => norm(drawnLabel(item)) === wanted) : undefined;
              if (target && busy === null) {
                // A button inside the component keeps the interaction of its layer.
                recordClick(element, { x: click.x, y: click.y }, target);
                onClickNode(target, childCtx);
                return;
              }
              if (click.field && !isClickable(original, ctx)) return recordClick(element, { x: click.x, y: click.y }, original);
              // As a click on the element itself: its interaction, or that of what is around it.
              element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: click.x, clientY: click.y }));
            }}
          />
        </Suspense>,
      ];
      className = undefined;
    }

    if (disabled && !variantUsed && !drawn) style = { ...style, opacity: 0.45 };
    if (loadingHere && !drawn) {
      // A spinner covers the label while it loads.
      if (!style.position) style.position = "relative";
      style = { ...style, cursor: "progress" };
      extra.push(
        <span key={key + ":spin"} aria-hidden style={{ position: "absolute", inset: 0, background: "inherit", borderRadius: "inherit", zIndex: 1 }}>
          <span className="pl-spinner" />
        </span>,
      );
    }
    const stateHandlers = (setVariants || setting) && !editing
      ? {
          onMouseEnter: () => setHovered(node.id),
          onMouseLeave: () => {
            setHovered((current) => (current === node.id ? null : current));
            setPressed((current) => (current === node.id ? null : current));
          },
          ...(setting ? { onMouseDown: () => setPressed(node.id), onMouseUp: () => setPressed((current) => (current === node.id ? null : current)) } : {}),
        }
      : {};
    const itemDrag = !ctx.inFixed ? itemDragHandlers(ctx) : {};
    // A gesture set on a row goes for all the rows of its table.
    const rowIds = ctx.row && ctx.row.row.node === original.id ? Object.values(behaviors.tables ?? {}).find((item) => item.rows.some((row) => row.node === original.id))?.rows.map((row) => row.node) ?? [] : [];
    const gestures = editing ? undefined : behaviors.gestures?.[original.id] ?? rowIds.map((id) => behaviors.gestures?.[id]).find(Boolean);
    const gesture = gestures ? swipe(gestures, (does) => runGesture(does, ctx), touchDragged) : {};
    if (gestures) style = { ...style, touchAction: gestures.left || gestures.right ? "pan-y" : style.touchAction, userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" };
    const hoverHandlers = mergeHandlers(mergeHandlers(mergeHandlers(stateHandlers as Handlers, figmaHandlers(original)), carouselHandlers(original)),
      mergeHandlers(mergeHandlers(itemDrag, gesture as Handlers), list ? listDropHandlers(node, listRecords(list).length) : {}));
    const drag = ctx.record?.isRoot ? ctx.record.drag : undefined;
    // Marks read by the finger drag to find where it is (an item, or a list to drop at its end).
    const dragData: Record<string, string> = {};
    if (drag) Object.assign(dragData, { "data-pl-drag-list": drag.list, "data-pl-drag-index": String(drag.index), "data-pl-drag-vertical": drag.vertical ? "1" : "0" });
    if (list?.sortable && !editing) Object.assign(dragData, { "data-pl-drop-list": node.id, "data-pl-drop-count": String(listRecords(list).length) });
    if (drag) {
      // The item being dragged fades; a line shows where it would land.
      style = { ...style, cursor: "grab", userSelect: "none" };
      if (dragged.current?.id === ctx.record?.record.id && dragged.current?.list === drag.list) style.opacity = 0.4;
      if (dropAt?.list === drag.list) {
        const line = theme.primary;
        if (dropAt.index === drag.index) style.boxShadow = `${drag.vertical ? `inset 0 3px 0 ${line}` : `inset 3px 0 0 ${line}`}${style.boxShadow ? `, ${style.boxShadow}` : ""}`;
        else if (dropAt.index === drag.index + 1 && drag.last) style.boxShadow = `${drag.vertical ? `inset 0 -3px 0 ${line}` : `inset -3px 0 0 ${line}`}${style.boxShadow ? `, ${style.boxShadow}` : ""}`;
      }
    }

    if (editing) {
      const isRoot = node.id === screen.root?.id;
      return (
        <div key={key} className={className} data-pl-id={original.id} style={{ ...style, ...editOutline(node.id) }} {...(isRoot ? editRootHandlers : editHandlers(selectTarget))}>
          {children}
          {extra}
        </div>
      );
    }

    const clickable = isClickable(node, ctx) && !(ctx.inControl && node.role !== "checkbox");
    if (clickable) {
      className = className ? `${className} pl-click` : "pl-click";
      return (
        <div
          key={key}
          className={className}
          style={style}
          role="button"
          tabIndex={drawn ? -1 : 0}
          aria-label={node.role === "checkbox" ? node.name : undefined}
          aria-pressed={node.role === "checkbox" ? Boolean(values[node.id]) : undefined}
          aria-disabled={disabled || undefined}
          {...hoverHandlers}
          draggable={drag ? true : undefined}
          {...dragData}
          data-pl-name={node.name}
          data-pl-id={original.id}
          aria-busy={busy === node.id || undefined}
          onClick={(event) => {
            event.stopPropagation();
            lastClick.current = event.currentTarget;
            if (!disabled && busy === null) onClickNode(node, ctx);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              if (!disabled) onClickNode(node, ctx);
            }
          }}
        >
          {children}
          {extra}
        </div>
      );
    }
    // A button without a link still answers to the finger.
    if (node.role === "button" && !ctx.inControl) className = className ? `${className} pl-press` : "pl-press";
    return (
      <div key={key} className={className} style={style} {...hoverHandlers} draggable={drag ? true : undefined} {...dragData} data-pl-name={node.name} data-pl-id={original.id}>
        {children}
        {extra}
      </div>
    );
  };

  const draw = (): ReactNode => {
    const root = screen.root;
    const content = root
      ? renderNode(whole && !root.scroll ? { ...root, style: { ...root.style, minHeight: `${Math.max(height!, contentHeight(root, screen.height))}px` } } : root, { key: "" })
      : <DeducedScreen screen={whole ? { ...screen, height: height! } : screen} model={model} onGo={go} onBack={back} canGoBack={state.history.length > 0} />;
    const scroll = root?.scroll ?? (whole ? "vertical" : undefined);
    if (!scroll) return content;
    return (
      <div style={{ position: "relative", width: screen.width, height: whole ? height! : screen.height, overflow: "hidden" }}>
        {whole && pull.sign}
        <div
          {...(whole ? pull.handlers(Object.keys(behaviors.tables ?? {}).length + Object.keys(behaviors.lists ?? {}).length > 0) : {})}
          ref={(element) => {
            if (!element || element.dataset.placed) return;
            element.dataset.placed = "1";
            element.scrollTop = scrolls.current.get(screen.id) ?? 0;
          }}
          onScroll={over || editing ? undefined : (event) => { if (event.target === event.currentTarget) scrolls.current.set(screen.id, event.currentTarget.scrollTop); }}
          style={{ width: "100%", height: "100%", overscrollBehavior: whole ? "contain" : undefined, overflowY: scroll === "horizontal" ? "hidden" : "auto", overflowX: scroll === "vertical" ? "hidden" : "auto" }}
        >
          {content}
        </div>
        {(over || editing) && bars.map((bar) => <div key={bar.key + ":fixed"} style={{ ...bar.style, zIndex: 5 }}>{bar.node}</div>)}
      </div>
    );
  };
  return { draw, bars };
  };

  if (!mainScreen) {
    return <div style={{ padding: 24, fontFamily: "system-ui, sans-serif", color: "#475467" }}>Aucun écran à afficher.</div>;
  }
  const main = makeRenderer(mainScreen);
  const mainDrawn = main.draw();
  const leavingScreen = leaving && leaving.transition.type !== "SMART_ANIMATE" ? scenarioState(screens.get(leaving.screen)) : undefined;
  const left = leavingScreen && leavingScreen.id !== mainScreen.id ? makeRenderer(leavingScreen) : null;
  const leftDrawn = left?.draw();
  const motion = leaving ? crossing(leaving.transition) : null;
  // The same bar on both screens: it stays still while they move behind it.
  const alike = (bar: Bar, others: Bar[]) => others.some((other) => other.bottom === bar.bottom && other.name === bar.name && Math.abs(parseFloat(other.height) - parseFloat(bar.height)) <= 2);
  const edge = "0 0 24px rgba(16,24,40,.14)";
  const settings = overlayScreen?.overlay ?? { position: "CENTER" as const, background: "rgba(16, 24, 40, 0.45)", close_outside: true };
  const closeOverlay = () => setState((current) => ({ ...current, overlay: null }));

  // Edit mode without a mouse: the arrows go from one element to the next, Enter selects it.
  const targets = () => [...new Set([...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-target]") ?? [])].map((element) => element.dataset.plTarget!))];
  const nodeOf = (id: string | null): PNode | null => {
    let found: PNode | null = null as PNode | null;
    if (id) walkNodes(mainScreen.root, (node) => { if (node.id === id) found = node; });
    return found;
  };
  const point = (id: string | undefined) => {
    if (!id) return;
    setEditHover(id);
    [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-target]") ?? [])].find((element) => element.dataset.plTarget === id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const pointed = editing && onSelect ? nodeOf(editHover) : null;
  const keyboard = editing && onSelect ? {
    tabIndex: 0,
    role: "group",
    "aria-label": `Aperçu de « ${mainScreen.name} » : flèches pour aller d’un élément à l’autre, Entrée pour le régler`,
    onFocus: (event: React.FocusEvent<HTMLElement>) => { if (event.target === event.currentTarget && event.target.matches(":focus-visible")) point(editHover ?? selected ?? targets()[0]); },
    onBlur: () => setEditHover(null),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.altKey) return; // the editor moves the selected element
      const ids = targets();
      const at = ids.indexOf(editHover ?? selected ?? "");
      const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 }[event.key];
      if (next !== undefined) {
        event.preventDefault();
        point(ids[Math.min(Math.max(next, 0), ids.length - 1)]);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (pointed) onSelect(pointed);
      } else if (event.key === "Escape") onSelect(null);
    },
  } : {};

  return (
    <div
      ref={rootRef}
      className={`pl-root${showHotspots && !editing ? " pl-hotspots" : ""}${editing ? " pl-edit" : ""}`}
      data-screen={mainScreen.id}
      style={{ position: "relative", overflow: "hidden", textAlign: "left", ...(height && !editing ? { height } : {}) }}
      onMouseLeave={() => setEditHover(null)}
      {...recorders}
      {...(phone && model.settings?.gestures !== false ? edgeBack(state.history.length > 0 || Boolean(state.overlay), back) : {})}
      {...keyboard}
    >
      {editing && onSelect && (
        <span aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>
          {pointed ? drawnLabel(pointed) || pointed.name : ""}
        </span>
      )}
      <style>{playerCss(model.theme.primary)}</style>
      <div key={`screen:${mainScreen.id}`} data-pl-screen={state.screen} className={`pl-anim${loading ? " pl-loading" : ""}`} style={motion ? { position: "relative", zIndex: 1, ...(left && !motion.leavesOver ? { boxShadow: edge } : {}), ...motion.enter } : undefined}>
        {mainDrawn}
      </div>
      {left && (
        <div key={`screen:${leavingScreen!.id}`} className="pl-leave" aria-hidden {...{ inert: "" }}
          style={{ position: "absolute", top: 0, left: 0, zIndex: motion!.leavesOver ? 3 : 0, pointerEvents: "none", ...(motion!.leavesOver ? { boxShadow: edge } : {}), ...motion!.leave }}>
          {leftDrawn}
        </div>
      )}
      {!editing && main.bars.map((bar) => (
        <div key={`bar:${bar.bottom}:${bar.name}`} data-pl-screen={state.screen} data-pl-side={bar.bottom ? "bottom" : "top"} className="pl-bar"
          style={{ ...bar.style, zIndex: 5, ...(motion && left && !alike(bar, left.bars) ? { zIndex: 2, ...barMotion(motion.enter, bar) } : {}) }}>
          {bar.node}
        </div>
      ))}
      {left?.bars.filter((bar) => !alike(bar, main.bars)).map((bar) => (
        <div key={`left:${bar.bottom}:${bar.name}`} className="pl-leave" aria-hidden {...{ inert: "" }}
          style={{ ...bar.style, zIndex: motion!.leavesOver ? 4 : 0, pointerEvents: "none", ...barMotion(motion!.leave, bar) }}>
          {bar.node}
        </div>
      ))}
      {alert && (
        <div role="alert" style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 30, maxWidth: "calc(100% - 24px)",
          background: "#B42318", color: "#FFFFFF", borderRadius: 10, padding: "10px 14px", font: `500 14px ${model.theme.font}`, boxShadow: "0 8px 24px rgba(16,24,40,.2)" }}>
          {alert}
        </div>
      )}
      {notice && (
        <div role="status" style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 30, maxWidth: "calc(100% - 24px)", whiteSpace: "pre-wrap",
          background: "#1D2939", color: "#FFFFFF", borderRadius: 10, padding: "10px 14px", font: `500 14px ${model.theme.font}`, boxShadow: "0 8px 24px rgba(16,24,40,.2)" }}>
          {notice}
        </div>
      )}
      {overlayScreen && (
        <div
          style={{ position: "absolute", inset: 0, zIndex: 20, display: "flex", background: settings.background ?? "transparent", ...OVERLAY_ALIGN[settings.position],
            // Opened while hovering (a tooltip, a menu): the pointer stays on the layer under it.
            ...(temporary.current === overlayScreen.id ? { pointerEvents: "none" as const } : {}) }}
          onClick={settings.close_outside && !editing ? closeOverlay : undefined}
          data-overlay={overlayScreen.id}
        >
          <div className="pl-anim" data-pl-screen={overlayScreen.id} style={{ maxWidth: "100%", maxHeight: "100%", overflow: "auto", ...(animation(state.transition) ?? { animation: "pl-fade 160ms ease-out both" }) }} onClick={(event) => event.stopPropagation()}>
            {makeRenderer(overlayScreen, true).draw()}
          </div>
        </div>
      )}
    </div>
  );
});

/** Écran prévu (flow, arborescence) mais absent de la maquette : version simple, aux couleurs du design system. */
function DeducedScreen({ screen, model, onGo, onBack, canGoBack }: { screen: Screen; model: Model; onGo: (id: string) => void; onBack: () => void; canGoBack: boolean }) {
  const theme = model.theme;
  const names = new Map(model.screens.map((item) => [item.id, item.name]));
  const button: CSSProperties = {
    minHeight: 44, padding: "0 18px", borderRadius: 8, border: 0, background: theme.primary, color: "#FFFFFF",
    font: `600 15px ${theme.font}`, cursor: "pointer", textAlign: "left",
  };
  const textLink: CSSProperties = { border: 0, background: "transparent", color: theme.primary, padding: "4px 0", font: `500 14px ${theme.font}`, cursor: "pointer" };
  const main = screen.links.filter((link) => link.source !== "global");
  const globals = screen.links.filter((link) => link.source === "global");
  const status = { existing: "Écran existant, sans maquette", new: "Écran à faire", redo: "Écran à refaire" }[screen.status ?? "new"] ?? "Écran sans maquette";
  return (
    <div style={{ width: screen.width, minHeight: screen.height, background: theme.background, color: theme.text, fontFamily: theme.font, padding: 32, display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ alignSelf: "flex-start", fontSize: 12, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 999, background: "rgba(16,24,40,.06)", color: "#475467" }}>
          {screen.status ? status : "Écran sans maquette"}
        </span>
        <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.2 }}>{screen.name}</h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: "#475467", whiteSpace: "pre-line" }}>
          {screen.note || "Cet écran est prévu par le parcours ; sa maquette reste à faire."}
        </p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 420 }}>
        {main.map((link, index) => (
          <button key={index} type="button" style={button} onClick={() => onGo(link.target)}>
            {link.label || names.get(link.target) || link.target}
            {link.conditions.length > 0 && (
              <span style={{ display: "block", fontWeight: 400, fontSize: 13, opacity: 0.85 }}>
                si {link.conditions.map((c) => `${c.decision} ${c.answer}`).join(", ")}
              </span>
            )}
          </button>
        ))}
        {canGoBack && (
          <button type="button" onClick={onBack} style={{ ...button, background: "transparent", color: theme.primary, padding: 0 }}>
            ← Retour
          </button>
        )}
      </div>
      {globals.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", marginTop: "auto", paddingTop: 16, borderTop: "1px solid rgba(16,24,40,.08)" }}>
          {globals.map((link, index) => (
            <button key={index} type="button" style={textLink} onClick={() => onGo(link.target)}>
              {link.label || names.get(link.target)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Met l'écran à l'échelle de la place disponible : « width » réduit un écran trop large (jamais
 * d'agrandissement), « none » le laisse à 100 %.
 */
export function ScaledFrame({ width, children, fit = "width", maxScale = 1 }: { width: number; children: ReactNode; fit?: "width" | "none"; maxScale?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const update = () => {
      const room = outer.current?.clientWidth ?? width;
      const next = fit === "none" ? 1 : Math.min(maxScale, room / Math.max(width, 1));
      setAvailable(room);
      setScale(next);
      setHeight((inner.current?.scrollHeight ?? 0) * next);
    };
    update();
    const observer = new ResizeObserver(update);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [width, fit, maxScale]);

  return (
    <div ref={outer} style={{ width: "100%", height, overflow: "hidden" }}>
      <div
        ref={inner}
        style={{ width, transform: `scale(${scale})`, transformOrigin: "top left", marginLeft: Math.max(0, (available - width * scale) / 2) }}
      >
        {children}
      </div>
    </div>
  );
}
