/** Ce que le lecteur donne à chaque écran qu’il dessine, à chaque rendu. */
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { usePull } from "../gestures";
import type { Names } from "../rules";
import type { PlayerState } from "../state";
import type { RowView } from "../tables";
import type { DataRecord, Entity, Model, PNode, Scenario, Screen, TableBinding } from "../types";
import type { RunFigma } from "../useFigmaActions";
import type { Navigation } from "../useNavigation";
import type { PlayerEvent } from "../useRecorder";

export interface DropPlace { list: string; index: number }

export interface PlayerEnv {
  model: Model;
  state: PlayerState;
  setState: Dispatch<SetStateAction<PlayerState>>;
  stateRef: MutableRefObject<PlayerState>;
  /** Every screen, in the format shown. */
  screens: Map<string, Screen>;
  entities: Map<string, Entity>;
  tables: { screen: string; table: TableBinding }[];
  lasting: Set<string>;
  /** What the rules of a screen can speak of, by screen. */
  ruleNames: Map<string, Names>;
  editing: boolean;
  asDrawn: boolean;
  selected: string | null;
  onSelect: ((node: PNode | null) => void) | undefined;
  scenario: Scenario;
  profile: string | null;
  height: number | null;
  loading: boolean;
  /** The element that loads (a button that turns), before its action runs. */
  busy: string | null;
  setBusy: Dispatch<SetStateAction<string | null>>;
  hovered: string | null;
  setHovered: Dispatch<SetStateAction<string | null>>;
  pressed: string | null;
  setPressed: Dispatch<SetStateAction<string | null>>;
  focused: string | null;
  setFocused: Dispatch<SetStateAction<string | null>>;
  editHover: string | null;
  setEditHover: Dispatch<SetStateAction<string | null>>;
  /** Passwords shown in clear (the eye of the field). */
  revealed: Record<string, boolean>;
  setRevealed: Dispatch<SetStateAction<Record<string, boolean>>>;
  setAlert: (message: string | null) => void;
  /** Said by a rule: neither good nor bad news. */
  setNotice: (message: string | null) => void;
  dropAt: DropPlace | null;
  setDropAt: Dispatch<SetStateAction<DropPlace | null>>;
  /** The latest drop place, read when the finger lifts (the state of the render may be older). */
  dropRef: MutableRefObject<DropPlace | null>;
  /** A drag in progress: a « drag » interaction of Figma. */
  dragStart: MutableRefObject<{ x: number; y: number; id: string } | null>;
  /** Drag and drop of a list item: what is dragged. */
  dragged: MutableRefObject<{ entity: string; id: string; list: string } | null>;
  /** How to move a record into each list shown (screen and overlay each have their own). */
  movers: MutableRefObject<Map<string, (list: string, index: number) => void>>;
  /** A drag with the finger just ended: the tap that follows is not a click. */
  touchDragged: MutableRefObject<boolean>;
  /** A carousel dragged with the mouse. */
  panning: MutableRefObject<{ el: HTMLElement; x: number; left: number; moved: boolean; snap: string; behavior: string } | null>;
  /** The last field told as filled. */
  inputSeen: MutableRefObject<string>;
  lastClick: MutableRefObject<HTMLElement | null>;
  /** How far down each screen was. */
  scrolls: Navigation["scrolls"];
  go: Navigation["go"];
  back: Navigation["back"];
  runFigma: RunFigma;
  closeTemporary: () => void;
  send: (event: PlayerEvent) => void;
  recordClick: (target: EventTarget | null, point?: { x: number; y: number }, within?: PNode) => void;
  pull: ReturnType<typeof usePull>;
}

export interface RenderContext {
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

export type Handlers = Record<string, (event: never) => void>;

/** Two sets of event handlers on one element: both run. */
export function mergeHandlers(first: Handlers, second: Handlers): Handlers {
  const merged: Handlers = { ...first };
  for (const [name, handler] of Object.entries(second)) {
    const before = merged[name];
    merged[name] = before ? (event: never) => { before(event); handler(event); } : handler;
  }
  return merged;
}
