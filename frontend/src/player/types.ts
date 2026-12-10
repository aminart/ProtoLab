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
  /** Root of a screen that scrolls inside its frame. */
  scroll?: "vertical" | "horizontal" | "both";
  /** Root of a screen that opens over the current one. */
  overlay?: OverlaySettings;
  component?: { key: string; name: string; set: string; setKey?: string; props: Record<string, string> };
  role?: "input" | "button" | "checkbox";
  input?: { box: string; valueText: string | null; placeholder: string; label: string; multiline: boolean };
  nav?: { kind: "navigate" | "back" | "url"; screen?: string; url?: string; overlay?: boolean; from_flow?: boolean; source?: LinkSource; transition?: Transition };
}

export interface Transition {
  type: string;
  direction: string;
  duration: number;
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
  format: "text" | "long_text" | "number" | "date" | "email" | "phone";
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
  target: string;
}

export interface Action {
  type: "navigate" | "submit" | "delete" | "back" | "set" | "toggle" | "select";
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
}

export interface Behaviors {
  fields?: Record<string, FieldRule>;
  actions?: Record<string, Action>;
  lists?: Record<string, ListBinding>;
  bindings?: Record<string, { entity: string; field: string }>;
}

/** Where a planned link comes from: the Mermaid or Mapline flow, the Mapline tree, a global screen. */
export type LinkSource = "flow" | "sitemap" | "global";

export interface Link {
  target: string;
  label: string;
  conditions: { decision: string; answer: string }[];
  source?: LinkSource;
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
  /** Opens over the current screen (modal, message, menu). */
  overlay?: OverlaySettings | null;
  /** Render of the frame by Figma, for the comparison. */
  reference?: string | null;
}

export interface Entity {
  name: string;
  label: string;
  fields: { name: string; label: string; type: string; options?: string[] }[];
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

export interface Model {
  model_version: number;
  project: string;
  generated_at: string;
  start: string | null;
  modules: { id: string; title: string; screens: string[] }[];
  screens: Screen[];
  entities: Entity[];
  seed: Record<string, DataRecord[]>;
  theme: Theme;
  /** Images of the mockup, by Figma image reference. */
  images?: Record<string, string>;
  /** Variants of the component sets used by the screens, by component-set key. */
  variants?: Record<string, Variant[]>;
  version?: { id: string; label: string; created_at: string; screens: number };
}
