/** Modèle de prototype produit par le backend (backend/prototype_builder.py). */

export type Style = Record<string, string>;

export interface PNode {
  id: string;
  name: string;
  type: "box" | "text" | "svg";
  style: Style;
  children?: PNode[];
  text?: string;
  viewBox?: string;
  paths?: { d: string; fill: string | null; rule: string }[];
  /** Image fill: its Figma reference and how it fills the box (older models: true). */
  image?: boolean | { ref: string; scale: "cover" | "contain" | "tile" };
  /** Runs of a text with several styles (a bold word, a link). */
  spans?: { text: string; style?: Style }[];
  /** Interactive component: on click / on hover, change to the variant with these props. */
  change?: { click?: Record<string, string>; hover?: Record<string, string> };
  /** Stays in place while the screen scrolls: its box in the screen. */
  fixed?: { left: string; top: string; width: string; height: string };
  /** The menu at the bottom of a phone screen, not fixed in Figma: its box in the screen. */
  dock?: { left: string; top: string; width: string; height: string };
  /** Root of a screen that scrolls inside its frame. */
  scroll?: "vertical" | "horizontal" | "both";
  /** Root of a screen that opens over the current one. */
  overlay?: OverlaySettings;
  component?: { key: string; name: string; set: string; setKey?: string; props: Record<string, string> };
  /** Drawn by an imported React component: by the rules of a link with Figma, or with its own properties. */
  react?: { component: string; link?: string; props?: Record<string, string | number | boolean> };
  /** A field chosen in ProtoLab, not recognised by its name in Figma. */
  typed?: boolean;
  role?: "input" | "button" | "checkbox" | "upload" | "slider";
  /** A row that scrolls sideways (carousel): it snaps, and a mouse can drag it. */
  hscroll?: boolean;
  /** Properties bound to Figma variables: text, visibility, background or text colour. */
  vars?: { text?: string; visible?: string; fill?: string; color?: string };
  /** Hidden in ProtoLab (layout): left out in test, faded in the editor. */
  layout_hidden?: boolean;
  /** A copy made in ProtoLab (layout). */
  layout_copy?: boolean;
  input?: { box: string; valueText: string | null; placeholder: string; label: string; multiline: boolean };
  /** Every interaction of the layer in the Figma prototype: trigger, then its actions in order. */
  reactions?: Reaction[];
  nav?: { kind: "navigate" | "back" | "url"; screen?: string; url?: string; overlay?: boolean; from_flow?: boolean; source?: LinkSource; rule?: "back" | "next"; transition?: Transition };
}

export interface Transition {
  type: string;
  direction: string;
  duration: number;
  /** CSS timing function of the Figma easing (ease-out, spring…). */
  easing?: string;
}

export type ReactionTrigger = "click" | "hover" | "press" | "enter" | "leave" | "down" | "up" | "timeout" | "key" | "drag";

/** A Figma variable value or expression. */
export type Expr = { lit: unknown } | { var: string } | { fn: string; args: Expr[] };

export interface FigmaAction {
  kind: "navigate" | "overlay" | "swap" | "back" | "close" | "scroll" | "change" | "url" | "setvar" | "setmode" | "if";
  /** setvar: the variable and its new value. */
  variable?: string;
  value?: Expr;
  /** setmode: the collection and the mode it takes (light / dark…). */
  collection?: string;
  mode?: string;
  /** if: the first block whose condition holds runs (no condition: « else »). */
  blocks?: { condition: Expr | null; actions: FigmaAction[] }[];
  screen?: string;
  /** scroll: the layer to bring into view. */
  node?: string;
  url?: string;
  /** change: the variant properties the instance takes. */
  props?: Record<string, string>;
  transition?: Transition;
}

export interface Reaction {
  trigger: ReactionTrigger;
  actions: FigmaAction[];
  /** Milliseconds: after a timeout, or the delay of a mouse event. */
  delay?: number;
  /** Key codes of a « key pressed » trigger. */
  keys?: number[];
}

export interface OverlaySettings {
  position: "CENTER" | "TOP_LEFT" | "TOP_CENTER" | "TOP_RIGHT" | "BOTTOM_LEFT" | "BOTTOM_CENTER" | "BOTTOM_RIGHT";
  background: string | null;
  close_outside: boolean;
  /** Messages (success, information): close by themselves after this many milliseconds. */
  auto_close?: number;
}

export interface FieldRule {
  entity: string | null;
  field: string | null;
  required: boolean;
  format: "text" | "long_text" | "number" | "date" | "email" | "phone" | "select";
  /** select: the choices of the drop-down list. */
  options?: string[];
  message: string;
  min?: number;
  max?: number;
  min_length?: number;
  max_length?: number;
}

export interface Branch {
  field: string;
  op: ">" | ">=" | "<" | "<=" | "==" | "!=" | "empty" | "not_empty";
  value: unknown;
  target: string | null;
  /** Where the value compared comes from, for a special case set on a button: what was typed under the name
   * « field », a box of the screen, the number of items of a list, a variable. None: the record just made. */
  from?: "typed" | "checked" | "count" | "variable";
  /** Said instead of going on: under the field concerned, or in a message. */
  message?: string;
}

export type TransitionKind = "none" | "fade" | "slide" | "smart";

export interface Variable {
  name: string;
  label: string;
  type: "bool" | "choice" | "number";
  options: string[];
  initial: boolean | string | number;
}

export interface Action {
  type: "navigate" | "submit" | "delete" | "back" | "set" | "toggle" | "select" | "variable" | "collect" | "step";
  /** variable: which one, and how it changes. */
  variable?: string;
  op?: "set" | "toggle" | "add";
  value?: unknown;
  /** collect: adds an item to the list « into » (a basket): where each of its fields is read, the field that
   * counts, and the photo of each item of the catalogue. step: adds « value » to the number « field ». */
  into?: string;
  from?: Record<string, { field?: string; node?: string; value?: unknown }>;
  quantity?: string | null;
  photos?: { refs: (string | null)[]; originals: Record<string, unknown>[] };
  field?: string;
  /** How the next screen comes in (else the setting of the prototype). */
  transition?: TransitionKind;
  /** toggle / select: the variant properties the component takes. */
  props?: Record<string, string>;
  target: string | null;
  entity: string | null;
  set?: Record<string, unknown>;
  branches?: Branch[];
  /** The element stays disabled (variant Disabled) while the fields of the screen are not valid. */
  disabled_until_valid?: boolean;
}

export interface ListBinding {
  entity: string;
  template: string;
  items: string[];
  fields: Record<string, string>;
  target: string | null;
  /** Input whose text filters the list. */
  search?: string;
  /** Elements that turn a filter on and off at each click. */
  filters?: { node: string; field: string; op: Branch["op"]; value: unknown }[];
  sort?: { field: string; order: "asc" | "desc" };
  /** Layers of the template whose look changes from one item to the next (photo, icon, badge): the
   * matching layer of each item of the mockup. */
  swaps?: Record<string, string[]>;
  /** The values of each item of the mockup, to find the one a record resembles most. */
  originals?: Record<string, unknown>[];
  /** Found by ProtoLab in the mockup, not set by hand. */
  auto?: boolean;
  /** The photo of each item of the mockup: that of what was added takes its place. */
  photo?: string[];
  /** Items reordered by drag and drop, and moved to another list of the screen (kanban). */
  sortable?: boolean;
}

/** Shown only when the condition holds: on a field of the chosen (or listed) item, for some profiles. */
export interface Condition {
  /** On the number of items of a list. */
  count?: string;
  /** On a variable of the prototype. */
  variable?: string;
  entity?: string;
  field?: string;
  op?: Branch["op"];
  value?: unknown;
  profiles?: string[];
}

/** Rows a designer drew one by one: each keeps its drawing and shows a record. */
export interface TableRow {
  node: string;
  /** The record it shows; none for « created ». */
  record?: string;
  /** The columns each text shows, joined by « · ». */
  cells: Record<string, string[]>;
  /** What is drawn in each column. */
  values: Record<string, string>;
  /** The Figma variable that shows or hides the row, and those of what opens inside it. */
  visible: string | null;
  inner: string[];
  /** The row of what the visitor makes: the variable each column shows. */
  created?: Record<string, string>;
}

export interface TableBinding {
  entity: string;
  rows: TableRow[];
}

/** A card drawn for one record (« Prochain rendez-vous »): the next one or the last one of its table. */
export interface Digest {
  entity: string;
  which: "next" | "last";
  /** The card drawn for when there is none. */
  instead?: string;
}

/** What acts on a list beside it: a search field, chips, « Trier par », the headings of the columns. */
export interface Query {
  search?: string;
  chips?: { field: string; active: string | null; options: { node: string; value: string | null }[] };
  sorter?: string;
  headers?: Record<string, string>;
  sort?: { field: string; order: "asc" | "desc" };
}

/** What a finger does on an element, besides a tap. */
export interface GestureAction { type: "navigate" | "back" | "delete"; target: string | null }
export type Gestures = Partial<Record<"left" | "right" | "hold", GestureAction>>;

export interface TextBinding {
  /** « calcul »: worked out from a formula written in French (rules.ts). */
  formula?: string;
  /** Shows the record of this card (Digest). */
  digest?: string;
  /** count: what the list of this screen shows now, searched and filtered. */
  shown?: string;
  entity: string;
  field: string;
  /** The value replaces only this part of the text (« Marie » in « Bonjour Marie »). */
  part?: string;
  /** The other values the same text shows (« lundi 4 à 9:30 »). */
  parts?: { field: string; part: string }[];
  /** Read in the mockup of a detail: shown as drawn until an item of the list is chosen. */
  chosen?: boolean;
  /** Number of items, or total of a numeric field. */
  aggregate?: "count" | "sum";
  /** The number of pieces of each item, that multiplies it. */
  times?: string;
  /** What the mockup adds to the sum (delivery). */
  extra?: number;
  /** Read in the mockup of a basket: shown as drawn in the editor. */
  live?: boolean;
  /** Only the first word of what was typed (« Bonjour Camille »). */
  first?: boolean;
  where?: { field: string; op: Branch["op"]; value: unknown };
}

/** What the test shows: as designed, empty lists, a loading state, or a service that fails. */
export type Scenario = "normal" | "empty" | "loading" | "error";

export interface Profile {
  id: string;
  name: string;
  start: string | null;
}

export interface Behaviors {
  fields?: Record<string, FieldRule>;
  actions?: Record<string, Action>;
  lists?: Record<string, ListBinding>;
  tables?: Record<string, TableBinding>;
  bindings?: Record<string, TextBinding>;
  visibility?: Record<string, Condition>;
  /** Sentences read at the click, in order (rules.ts). */
  rules?: Record<string, { lines: string[] }>;
  gestures?: Record<string, Gestures>;
  queries?: Record<string, Query>;
  digests?: Record<string, Digest>;
  /** Photos that follow the item chosen in a list: the image of each item of the mockup. */
  pictures?: Record<string, { entity: string; refs: (string | null)[]; originals: Record<string, unknown>[] }>;
}

/** Where a planned link comes from: the Mermaid or Mapline flow, the Mapline tree, a global screen. */
export type LinkSource = "flow" | "sitemap" | "global" | "auto";

export interface Link {
  target: string;
  label: string;
  conditions: { decision: string; answer: string }[];
  source?: LinkSource;
}

/** Something ProtoLab does by itself on a screen, and why. Only in the editor and « Essayer », never in a test nor an export. */
export interface AutomaticItem {
  /** What it does and where: « submit:4:8 ». */
  id: string;
  node: string;
  /** The other layers that take part: the chips of a filter, the texts of a card. */
  nodes?: string[];
  family: string;
  label: string;
  why: string;
  on: boolean;
  /** Why it cannot be turned on here: its whole family is off, or the list it follows. */
  held?: string;
}

/** The same for the whole prototype. */
export interface AutomaticFamily {
  id: string;
  group: string;
  label: string;
  on: boolean;
  count: number;
}

export interface Screen {
  id: string;
  name: string;
  module: string;
  kind: "figma" | "deduced";
  width: number;
  height: number;
  root: PNode | null;
  links: Link[];
  behaviors: Behaviors;
  /** Expected content, from the Mapline sitemap. */
  note?: string;
  /** Mapline status: the screen exists, is to be made, or to be redone. */
  status?: "existing" | "new" | "redo" | null;
  /** Other mockups of the same screen, placed on its card in the tree: empty, error, filter open… */
  states?: { id: string; name: string; scenario: "empty" | "error" | "loading" | null }[];
  /** For a state: the screen (card) it belongs to. */
  state_of?: string;
  /** The order is placed here: this list is empty again once one leaves the screen. */
  clears?: string;
  /** Opens over the current screen (modal, message, menu). */
  overlay?: OverlaySettings | null;
  /** Containers whose children repeat (lists, cards): the first child is the template. */
  groups?: { container: string; template: string; texts: string[] }[];
  /** Composed in ProtoLab: its id among the free screens. */
  free?: string;
  /** The same screen in another format (desktop beside mobile), with the same behaviours. */
  alt?: { width: number; height: number; root: PNode; behaviors: Behaviors; groups?: Screen["groups"] } | null;
  /** Layout changes made in ProtoLab, said for the user. */
  layout_changes?: string[];
  /** Render of the frame by Figma, for the comparison. */
  reference?: string | null;
  automatic?: AutomaticItem[];
}

export interface Entity {
  name: string;
  label: string;
  /** Found in the mockups ({{…}} layers, lists): its records are the values of the mockup. */
  from_figma?: boolean;
  fields: { name: string; label: string; type: string; options?: string[]; unit?: string; decimals?: number }[];
}

export type DataRecord = Record<string, unknown> & { id: string };

export interface Theme {
  primary: string;
  danger: string;
  success: string;
  text: string;
  background: string;
  font: string;
}

export interface Variant {
  name: string;
  props: Record<string, string>;
  tree: PNode;
}

/** How a property of a React component is found from the Figma instance. */
export type PropRule =
  | { from: "prop"; prop: string; values: Record<string, string | number | boolean> }
  | { from: "text"; layer: string }
  | { from: "fixed"; value: string | number | boolean };

/** The React components of the prototype: their compiled files, run in an isolated frame. */
export interface ReactBundle {
  components: Record<string, { name: string; file: string; export: string; flags: string[] }>;
  files: Record<string, string>;
  links: Record<string, { component: string | null; props: Record<string, PropRule> }>;
}

export interface Model {
  model_version: number;
  project: string;
  generated_at: string;
  start: string | null;
  modules: { id: string; title: string; screens: string[] }[];
  screens: Screen[];
  entities: Entity[];
  seed: Record<string, DataRecord[]>;
  /** Lists filled during the test (the basket): empty, unless the test starts on them. */
  starts_empty?: string[];
  /** Figma variables that say what became of a row (cancelled, booked): they last as long as the data. */
  lasting?: string[];
  theme: Theme;
  /** Test profiles (requester, manager…). */
  profiles?: Profile[];
  /** Images of the mockup, by Figma image reference. */
  images?: Record<string, string>;
  /** Variants of the component sets used by the screens, by component-set key. */
  variants?: Record<string, Variant[]>;
  /** The families the layers ask for, and the font files the project or the app gives for them. */
  font_families?: string[];
  fonts?: { family: string; weight: string; style: string; url: string }[];
  settings?: { transition: TransitionKind; loading: boolean; loading_ms: number; gestures?: boolean };
  variables?: Variable[];
  /** Figma variables: value in each mode (aliases as { var }), and their collections (modes). */
  figma_variables?: Record<string, { name: string; type: string; collection: string; values: Record<string, unknown> }>;
  figma_collections?: Record<string, { name: string; default: string; modes: { id: string; name: string }[] }>;
  /** Fields whose typed value a text can show (« ce qui a été saisi dans… »). */
  typed_fields?: { name: string; label: string; screen: string }[];
  /** Composants réglés dans ProtoLab : variante de chaque état, animation, retouches d’apparence. */
  components?: Record<string, import("./components").ComponentSetting>;
  react?: ReactBundle;
  automatic?: AutomaticFamily[];
  version?: { id: string; label: string; created_at: string; screens: number };
}

export type Device = "auto" | "mobile" | "desktop";
