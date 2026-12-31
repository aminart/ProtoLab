import type { PropRule } from "../player/types";
export type Page = "projects" | "editor" | "tests" | "libraries" | "settings";

export interface Health {
  configured: boolean;
  missing: string[];
  model: string;
  version: string;
  /** The model reads images: captures go with the requests. */
  vision: boolean;
}

// --- Paramètres de connexion (repris de SpecGen) -------------------------------------
export type ConnectionKind = "local" | "enterprise";
export type SettingsField = "kind" | "api_base" | "api_key" | "ca_bundle" | "model" | "timeout" | "vision";

export interface ConnectionTest {
  ok: boolean;
  field: "api_base" | "api_key" | "certificate" | null;
  title: string;
  message: string;
  at: string;
  model?: string;
  checks?: { name: string; ok: boolean; message: string }[];
}

export interface ConnectionSettings {
  configured: boolean;
  missing: string[];
  env_fields: SettingsField[];
  env_file: string | null;
  storage_dir: string;
  kind: ConnectionKind;
  api_base: string;
  has_api_key: boolean;
  api_key_hint: string;
  certificate: { name: string; imported_at?: string; expires_at?: string } | null;
  model: string;
  timeout: number;
  vision: boolean;
  last_test: ConnectionTest | null;
}

export interface SettingsForm {
  kind: ConnectionKind;
  api_base: string;
  api_key: string | null;
  model: string;
  timeout: number;
  vision: boolean;
}

// --- Projets -------------------------------------------------------------------------
export interface ProjectListItem {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface LibraryFile {
  id: string;
  name: string;
  kind: "components" | "tokens";
  imported_at: string;
  components: number;
  tokens: number;
}

export interface LibrarySummary {
  files: LibraryFile[];
  components: number;
  tokens: number;
  /** Alias tokens ("{color.brand.primary}") that point to no imported token. */
  unresolved: string[];
}

export interface ImportError {
  file: string;
  message: string;
}

export interface AnalysisSummary {
  at: string;
  entities: { name: string; label: string; fields: number; records: number }[];
  profiles: { name: string; description: string }[];
  warnings: string[];
}

export interface VersionInfo {
  id: string;
  label: string;
  created_at: string;
  screens: number;
}

export interface FigmaFile {
  id: string;
  name: string;
  imported_at: string;
  pages: { id: string; name: string; frames: number }[];
  page_id: string | null;
  frames: string[];
  error: string | null;
}

export interface ChatChange {
  kind: "fields" | "actions" | "lists" | "bindings" | "data";
  key: string;
  label: string;
}

export interface ChatEntry {
  id: string;
  at: string;
  message: string;
  selection: string | null;
  reply: string;
  changes: ChatChange[];
  dropped: string[];
  undone: boolean;
}

export interface ProjectOverview {
  fonts: { id: string; family: string; weight: string; style: string }[];
  id: string;
  name: string;
  updated_at: string;
  context: {
    name: string;
    imported_at: string;
    title: string;
    sections: string[];
    diagrams: number;
    screens: number;
    modules: number;
    error: string | null;
  } | null;
  specs: { id: string; name: string; title: string; imported_at: string; screen: string | null }[];
  figma: {
    files: FigmaFile[];
    frames: number;
    interactions: number;
    instances: number;
    images: number;
    icons_without_geometry: number;
    absolute_zones: number;
    error: string | null;
  } | null;
  library: (LibrarySummary & { inventory: Record<"project" | "global" | "local" | "missing", number> }) | null;
  global_library: LibrarySummary | null;
  analysis: AnalysisSummary | null;
  /** Mode direct: the Figma import is ready to test, fields and data read in the layers. */
  direct: boolean;
  versions: VersionInfo[];
  /** When the last Figma import replaced mockups: it can be taken back. */
  figma_previous: string | null;
  mapline: MaplineSummary | null;
  profiles: { id: string; name: string; start: string | null }[];
  suggested_profiles: string[];
  images: { fills: number; renders: number; used: number; missing: string[]; missing_count: number };
  imported?: number;
  import_errors?: ImportError[];
}

export interface FlowLink {
  target: string;
  target_name?: string;
  label: string;
  conditions: { decision: string; answer: string }[];
  via?: string[];
  source?: "flow" | "sitemap" | "global";
}

/** Where a screen sits in the Mapline sitemap. */
export interface MaplinePlace {
  parent: string | null;
  depth: number;
  global: boolean;
  status: "existing" | "new" | "redo";
  modal: boolean;
  note: string;
  extras: { id: string; kind: "modal" | "error" | "success" | "info"; name: string }[];
  extra_kind?: "modal" | "error" | "success" | "info";
}

export interface MaplineSummary {
  name: string;
  imported_at: string;
  title: string;
  sitemap_id: string | null;
  sitemaps: { id: string; name: string; screens: number }[];
  flows: { id: string; name: string; linked: number; used: boolean }[];
  screens: number;
  with_mockup: number;
  missing_extras: number;
  outside: number;
}

export interface StructureScreen {
  id: string;
  name: string;
  module: string;
  frame: string | null;
  frame_name: string | null;
  spec: string | null;
  kind: "figma" | "deduced" | "figma_only";
  excluded: boolean;
  links: FlowLink[];
  enriched: string | null;
  behavior_counts: Record<"fields" | "actions" | "lists" | "bindings", number>;
  /** How the frame was found: by name ("auto", with a score from 1 to 3) or chosen ("manual"). */
  match: "auto" | "manual" | null;
  match_score: number | null;
  mapline: MaplinePlace | null;
}

export interface Structure {
  modules: { id: string; title: string; screens: string[] }[];
  screens: StructureScreen[];
  start: string | null;
  warnings: { level: "info" | "warning"; message: string }[];
  frames: { id: string; name: string }[];
  specs: { id: string; name: string; title: string }[];
  inventory: {
    components: { key: string; name: string; count: number; source: "project" | "global" | "local" | "missing" }[];
    counts: Record<"project" | "global" | "local" | "missing", number>;
  };
  mermaid_error: string | null;
  has_context: boolean;
  has_figma: boolean;
  analysis: AnalysisSummary | null;
  decisions: string[];
  source: "tree" | "mapline" | "mermaid" | null;
  missing_extras: (MaplinePlace & { id: string; name: string })[];
}

export interface GlobalLibrary extends LibrarySummary {
  components_list: { name: string; key: string }[];
  tokens_list: { name: string; type: string; value: string | number; collection: string }[];
}

export interface MatchProposal {
  frame: string;
  frame_name: string;
  frame_id: string;
  screen: string;
  screen_name: string;
  reason: string;
}

export interface MatchResult {
  proposals: MatchProposal[];
  with_images: boolean;
  candidates: number;
}

export type TreeCardKind = "screen" | "modal" | "error" | "success" | "info";

export interface TreeState {
  frame: string;
  name: string;
  frame_name: string;
  scenario: "empty" | "error" | "loading" | null;
}

export interface TreeCard {
  id: string;
  name: string;
  parent: string | null;
  global: boolean;
  kind: TreeCardKind;
  kind_label: string;
  status: "existing" | "new" | "redo" | null;
  note: string;
  mapline: boolean;
  removed_from_mapline?: boolean;
  screen: string | null;
  screen_name: string | null;
  /** The same screen in another format (desktop beside mobile). */
  alt?: string | null;
  alt_name?: string | null;
  states: TreeState[];
}

export interface TreeTrayItem {
  frame: string;
  name: string;
  width: number | null;
  height: number | null;
  suggestion: { card: string; card_name: string; role: "screen" | "state"; state: string; exact?: boolean } | null;
}

export interface TreeView {
  source: "mapline" | "manual";
  exists: boolean;
  cards: TreeCard[];
  tray: TreeTrayItem[];
  placed: number;
  frames: number;
  cards_with_screen: number;
  has_mapline: boolean;
  mapline_name: string | null;
  has_figma: boolean;
  start: string | null;
  in_model: string[];
  warnings: { level: "info" | "warning"; message: string }[];
}

export interface ComponentStateRow {
  id: string;
  name: string;
  props: Record<string, string> | null;
  /** The variant was found by its name, not chosen. */
  auto: boolean;
  custom: boolean;
  trigger: "click" | "hover" | null;
  style: Record<string, Record<string, string>>;
}

export interface ComponentLayer {
  path: string;
  name: string;
  type: "box" | "text" | "svg";
  depth: number;
  style: Record<string, string>;
  text?: string;
}

export interface ComponentItem {
  key: string;
  name: string;
  count: number;
  screens: string[];
  screen: string;
  kind: string;
  kind_auto: boolean;
  kind_label: string;
  level: "atom" | "molecule" | "organism";
  parts: string[];
  part_keys: string[];
  inside: string[];
  variants: Record<string, string>[];
  has_library: boolean;
  instance: import("../player/types").PNode;
  layers: ComponentLayer[];
  state_layers: Record<string, Record<string, Record<string, string>>>;
  animation: "none" | "soft" | "dynamic";
  states: ComponentStateRow[];
  custom_states: { id: string; name: string; trigger: "click" | "hover" }[];
  overrides: number;
  reviewed: boolean;
  missing_states: string[];
  report: string;
  /** Used in the screens; otherwise only in a library, set in advance. */
  used: boolean;
  library_variants?: import("../player/types").Variant[];
}

export interface ComponentsView {
  items: ComponentItem[];
  kinds: Record<string, string>;
  states: Record<string, string>;
  editable: string[];
}

export interface ComponentChange {
  kind?: string;
  reset_kind?: boolean;
  animation?: "none" | "soft" | "dynamic";
  reviewed?: boolean;
  custom_states?: { id?: string; name: string; trigger: "click" | "hover" }[];
  states?: Record<string, { props?: Record<string, string> | null | "auto"; style?: Record<string, Record<string, string>> } | null>;
  reset?: boolean;
}

export interface HistoryView {
  undo: string[];
  redo: string[];
  /** The change « Annuler » would take back now. */
  last?: string | null;
}

/** One difference between the mockup in the project and the new export, to take or to leave. */
export interface ReimportChange {
  id: string;
  kind: "text" | "look" | "layout" | "link" | "visible" | "added" | "removed" | "moved" | "variant" | "order" | "rest";
  node: string;
  label: string;
  detail: string;
  print: string;
  accept: boolean;
  reason: string | null;
}

/** Screen → "all" (left as it is), or the refused changes with their print. */
export type Refusals = Record<string, "all" | Record<string, string>>;

export interface ReimportDiff {
  modified: { frame: string; name: string; screen: string | null; lines: string[]; changes: ReimportChange[]; recreated?: number }[];
  added: { frame: string; name: string; suggestion?: string | null }[];
  removed: { frame: string; name: string; screen: string | null; interactions: number }[];
  conflicts: { key: string; component: string; path: string; layer: string; prop: string; mine: string; before: string | null; after: string | null }[];
  kept: number;
  to_check: number;
  /** The interactions whose element is gone from Figma. */
  lost?: { screen: string; label: string }[];
  unchanged: number;
  errors: { file: string; message: string }[];
  first_import: boolean;
}

/** A link offered after an import, for an element that leads nowhere. */
export interface LinkIdea {
  screen: string;
  node: string;
  label: string;
  /** A screen, or « back ». */
  target: string;
  reason: string;
}

export interface PrototypeSettingsView {
  settings: { transition: import("../player/types").TransitionKind; loading: boolean; loading_ms: number; gestures: boolean };
  variables: import("../player/types").Variable[];
}

// --- Tests utilisateurs -------------------------------------------------------------------

export type TaskResult = "success" | "help" | "fail";
export type NoteKind = "block" | "friction" | "quote" | "idea" | "help" | "note";

export interface TestTask {
  id: string;
  title: string;
  instruction: string;
  start: string | null;
  goals: string[];
  path: string[];
}

export interface UserTest {
  id: string;
  name: string;
  created_at: string;
  version_id: string;
  version_label: string;
  flow: { id: string; name: string } | null;
  profile: string | null;
  scenario: import("../player/types").Scenario;
  device: import("../player/types").Device;
  tasks: TestTask[];
  sessions: number;
}

export interface TestsView {
  tests: UserTest[];
  flows: { id: string; name: string; linked: number }[];
}

export interface SessionEvent {
  type: "screen" | "click" | "miss" | "input" | "error" | "goal" | "task_start" | "task_end";
  t: number;
  screen?: string;
  overlay?: string;
  node?: string;
  label?: string;
  task?: string;
  x?: number;
  y?: number;
  gave_up?: boolean;
}

export interface SessionNote {
  id: string;
  kind: NoteKind;
  text: string;
  screen: string | null;
  task: string | null;
  t: number;
}

export interface TaskRun {
  id: string;
  title: string;
  started: boolean;
  finished: boolean;
  duration: number | null;
  clicks: number;
  misses: number;
  errors: number;
  path: string[];
  expected: string[];
  detours: string[];
  goal: boolean;
  last_screen: string | null;
  result: TaskResult | null;
  result_by: string | null;
  ease: number | null;
}

export interface SessionSummary {
  id: string;
  test_id: string;
  participant: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  version_label: string;
  version_id: string;
  tasks: number;
  done: number;
  success: number;
  help: number;
  fail: number;
  notes: number;
  /** Time spent on the tasks, in ms. */
  time: number | null;
}

/** Written on the prototype shared as a file, by someone who sent it back. */
export interface ReviewComment {
  id: string;
  /** The file it came in. */
  file: string;
  author: string;
  screen: string;
  screen_name: string;
  x: number;
  y: number;
  text: string;
  done?: boolean;
}

export interface TestSession {
  id: string;
  test_id: string;
  participant: string;
  version_id: string;
  version_label: string;
  screens: Record<string, string>;
  profile: string | null;
  scenario: import("../player/types").Scenario;
  device: import("../player/types").Device;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  tasks: TestTask[];
  events: SessionEvent[];
  notes: SessionNote[];
  runs: TaskRun[];
}

export interface ScreenFinding {
  id: string;
  name: string;
  visitors: number;
  time: number | null;
  misses: number;
  errors: number;
  level: "block" | "friction" | "fluid";
  reasons: string[];
  notes: (SessionNote & { participant: string })[];
  clicks: { x: number; y: number; miss: boolean; label: string; version: string }[];
}

export interface Synthesis {
  sessions: number;
  /** Those who did every task. */
  succeeded: number;
  participants: string[];
  versions: string[];
  tasks: { id: string; title: string; count: number; success: number; help: number; fail: number; time: number | null; ease: number | null; misses: number; detoured: number }[];
  screens: ScreenFinding[];
  quotes: (SessionNote & { participant: string; screen_name: string })[];
}

/** Écrans composés dans ProtoLab (backend/free_screens.py). */
export type BlockKind = "text" | "button" | "input" | "checkbox" | "image" | "divider" | "spacer" | "box" | "component" | "react";

export interface FreeLayout {
  direction: "row" | "column";
  gap: number;
  padding: number;
  align: "start" | "center" | "end" | "stretch";
  justify: "start" | "center" | "end" | "between";
}

export interface FreeBlock extends Partial<Omit<FreeLayout, "align">> {
  id: string;
  kind: BlockKind;
  width: "auto" | "fill" | number;
  height: "auto" | number;
  x?: number;
  y?: number;
  text?: string;
  size?: "title" | "subtitle" | "body" | "caption";
  look?: "primary" | "secondary" | "link";
  color?: string | null;
  align?: FreeLayout["align"];
  label?: string;
  placeholder?: string;
  multiline?: boolean;
  radius?: number;
  background?: string | null;
  border?: string | null;
  children?: FreeBlock[];
  key?: string;
  component?: string;
  props?: Record<string, string | number | boolean>;
  texts?: Record<string, string>;
  /** Added to a mockup of Figma: the layer it is in, and the one before it. */
  in?: string;
  after?: string | null;
}

export interface FreeScreen extends FreeLayout {
  id: string;
  name: string;
  width: number;
  height: number;
  background: string;
  blocks: FreeBlock[];
  /** Its screen in the prototype. */
  screen?: string | null;
}

/** A change of place in a mockup of Figma (backend/layout.py). « after »: right after a sibling, or first. */
export type LayoutOp = "up" | "down" | "hide" | "show" | "duplicate" | "unduplicate" | "after";

export interface PaletteItem {
  key: string;
  name: string;
  props: Record<string, string>;
  variants: Record<string, string>[];
  texts: { layer: string; name: string; text: string }[];
}

export interface ReactProp {
  name: string;
  type: "enum" | "boolean" | "string" | "number" | "node" | "function" | "other";
  values?: (string | number)[];
  required?: boolean;
  default?: string | number | boolean;
}

export interface ReactComponentInfo {
  id: string;
  name: string;
  file: string;
  export: string;
  props: ReactProp[];
  extra?: ReactProp[];
  /** From the design system: there in every project. */
  shared?: boolean;
}

export interface FreeScreensView {
  screens: FreeScreen[];
  /** Blocks added to the mockups of Figma, by screen. */
  added: Record<string, FreeBlock[]>;
  palette: PaletteItem[];
  react: ReactComponentInfo[];
  created?: string;
}

export interface ReactLink {
  component: string | null;
  props: Record<string, PropRule>;
}

export interface FigmaComponent {
  key: string;
  name: string;
  count: number;
  kind: string;
  props: Record<string, string[]>;
  texts: { layer: string; text: string }[];
  instance: import("../player/types").PNode;
  suggestion: ReactLink | null;
}

/** What React files ask for and was not imported. */
export interface MissingImport {
  name: string;
  kind: "file" | "style" | "image" | "package";
  from: string[];
}

/** The React components of the design system. */
export interface SharedReact {
  files: { path: string; size: number; at: string }[];
  components: { id: string; name: string; file: string }[];
  missing: MissingImport[];
}

export interface ReactView {
  files: { path: string; size: number; at: string }[];
  components: ReactComponentInfo[];
  links: Record<string, ReactLink>;
  /** Those of `links` that hold in every project. */
  common_links: string[];
  /** Of the files of this project. */
  missing: MissingImport[];
  figma: FigmaComponent[];
}
