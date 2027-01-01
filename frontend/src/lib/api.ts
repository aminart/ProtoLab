import { AiStopped, followAi, type AiPlace } from "./aiCalls";
import type { FileKind } from "./importFolder";
import { mergePrototype, type SentPrototype } from "./prototype";
import type { Model, ReactBundle } from "../player/types";
import type {
  AnalysisSummary, ChatEntry, ConnectionSettings, ConnectionTest, GlobalLibrary, SharedReact, Health, ImportError, ProjectListItem, ProjectOverview, SettingsForm, Structure, VersionInfo, MatchResult, TreeView, TreeCardKind, ComponentsView, ComponentChange, HistoryView, LinkIdea, ReimportDiff, PrototypeSettingsView, FreeBlock, FreeScreen, FreeScreensView, LayoutOp, ReactComponentInfo, ReactLink, ReactProp, ReactView, Refusals, NoteKind, SessionSummary, Synthesis, ReviewComment, TestSession, TestsView, UserTest } from "./types";

const UNREACHABLE =
  "Le serveur ProtoLab ne répond pas : la fenêtre où il tourne (Terminal ou invite de commandes) a peut-être été fermée, ou il s’est arrêté sur une erreur. Relancez-le, puis rechargez la page.";

/** fetch, with a readable message when the server cannot be reached (instead of « Failed to fetch »). */
async function call(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    throw new Error(UNREACHABLE);
  }
}

async function parseError(response: Response): Promise<Error> {
  let detail = `Erreur ${response.status}`;
  try {
    const payload = await response.json();
    if (typeof payload.detail === "string") detail = payload.detail;
  } catch {
    // Non-JSON error body: keep the status message.
  }
  return response.status === 499 ? new AiStopped(detail) : new Error(detail);
}

async function request<T>(path: string, body?: unknown, method?: string, headers?: Record<string, string>): Promise<T> {
  const response = await call(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw await parseError(response);
  return response.json() as Promise<T>;
}

/** Une demande à l'IA : suivie pendant que le modèle travaille, elle peut être arrêtée. */
const askAi = <T>(path: string, body: unknown, place: AiPlace = "other") => followAi(place, (id) => request<T>(path, body, "POST", { "X-AI-Request": id }));

/** Name sent with a file: its path inside the chosen folder when there is one ("tokens/button.json"). */
export function fileLabel(file: File): string {
  return (file as File & { webkitRelativePath?: string }).webkitRelativePath || (file as File & { relativePath?: string }).relativePath || file.name;
}

async function uploadMany<T>(path: string, files: File[], fields: Record<string, string> = {}): Promise<T> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const file of files) form.append("files", file, fileLabel(file));
  const response = await call(path, { method: "POST", body: form });
  if (!response.ok) throw await parseError(response);
  return response.json() as Promise<T>;
}

async function upload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const response = await call(path, { method: "POST", body: form });
  if (!response.ok) throw await parseError(response);
  return response.json() as Promise<T>;
}

const project = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

export interface ScreenUpdate {
  frame?: string;
  spec?: string;
  excluded?: boolean;
  name?: string;
}

/** The last prototype received: the server then only sends the screens that changed. */
let received: { id: string; copy: string; model: Model } | null = null;

export const api = {
  health: () => request<Health>("/api/health"),
  settings: () => request<ConnectionSettings>("/api/settings"),
  saveSettings: (form: SettingsForm) => request<ConnectionSettings>("/api/settings", form, "PUT"),
  clearSettings: () => request<ConnectionSettings>("/api/settings", undefined, "DELETE"),
  testSettings: (form: SettingsForm) => request<ConnectionTest>("/api/settings/test", form),
  removeCertificate: () => request<ConnectionSettings>("/api/settings/certificate", undefined, "DELETE"),
  uploadCertificate: (file: File) => upload<ConnectionSettings>("/api/settings/certificate", file),

  projects: () => request<ProjectListItem[]>("/api/projects"),
  createProject: (name: string) => request<ProjectOverview>("/api/projects", { name }),
  project: (id: string) => request<ProjectOverview>(project(id)),
  renameProject: (id: string, name: string) => request<ProjectOverview>(project(id), { name }, "PATCH"),
  setDirect: (id: string, direct: boolean) => request<ProjectOverview>(project(id), { direct }, "PATCH"),
  renameData: (id: string, entity: string, change: { label?: string; fields?: Record<string, string> }) => request<{ ok: boolean }>(`${project(id)}/data/${encodeURIComponent(entity)}/labels`, change, "PUT"),
  generateData: (id: string, count: number) => askAi<{ analysis: AnalysisSummary | null; generated: Record<string, number>; warnings: string[] }>(`${project(id)}/data/generate`, { count }),
  deleteProject: (id: string) => request<{ ok: boolean }>(project(id), undefined, "DELETE"),

  uploadContext: (id: string, file: File) => upload<ProjectOverview>(`${project(id)}/context`, file),
  deleteContext: (id: string) => request<ProjectOverview>(`${project(id)}/context`, undefined, "DELETE"),
  uploadSpec: (id: string, file: File) => upload<ProjectOverview>(`${project(id)}/specs`, file),
  deleteSpec: (id: string, specId: string) => request<ProjectOverview>(`${project(id)}/specs/${specId}`, undefined, "DELETE"),
  uploadFigma: (id: string, files: File[], refused?: Refusals) => uploadMany<ProjectOverview>(`${project(id)}/figma`, files, refused ? { refused: JSON.stringify(refused) } : {}),
  sortFolder: (files: File[]) => uploadMany<{ files: { kinds: FileKind[]; message: string }[] }>("/api/folder/sort", files),
  linkIdeas: (id: string) => request<{ ideas: LinkIdea[] }>(`${project(id)}/link-ideas`),
  acceptLinkIdeas: (id: string, links: { screen: string; node: string; target: string }[]) => request<{ linked: number }>(`${project(id)}/link-ideas`, { links }),
  revertFigma: (id: string) => request<ProjectOverview>(`${project(id)}/figma/revert`, {}),
  previewFigma: (id: string, files: File[]) => uploadMany<ReimportDiff>(`${project(id)}/figma/preview`, files),
  changeLayout: (id: string, screenId: string, node: string, op: LayoutOp, after?: string | null) =>
    request<{ changes: string[] }>(`${project(id)}/layout/${encodeURIComponent(screenId)}`, { node, op, after }, "PUT"),
  resetLayout: (id: string, screenId: string) => request<{ changes: string[] }>(`${project(id)}/layout/${encodeURIComponent(screenId)}`, undefined, "DELETE"),
  choosePage: (id: string, fileId: string, pageId: string) => request<ProjectOverview>(`${project(id)}/figma/${fileId}/page`, { page_id: pageId }, "PUT"),
  deleteFigma: (id: string, fileId: string) => request<ProjectOverview>(`${project(id)}/figma/${fileId}`, undefined, "DELETE"),

  updateProfiles: (id: string, profiles: { id?: string; name: string; start: string | null }[]) => request<ProjectOverview>(`${project(id)}/profiles`, { profiles }, "PUT"),
  uploadImages: (id: string, files: File[]) => uploadMany<ProjectOverview>(`${project(id)}/images`, files),
  deleteImages: (id: string) => request<ProjectOverview>(`${project(id)}/images`, undefined, "DELETE"),
  uploadFonts: (id: string, files: File[]) => uploadMany<ProjectOverview>(`${project(id)}/fonts`, files),
  deleteFont: (id: string, fontId: string) => request<ProjectOverview>(`${project(id)}/fonts/${fontId}`, undefined, "DELETE"),
  uploadMapline: (id: string, file: File) => upload<ProjectOverview>(`${project(id)}/mapline`, file),
  chooseMapline: (id: string, choice: { sitemap_id?: string; flows?: string[] }) => request<ProjectOverview>(`${project(id)}/mapline`, choice, "PUT"),
  deleteMapline: (id: string) => request<ProjectOverview>(`${project(id)}/mapline`, undefined, "DELETE"),
  setBehavior: (id: string, screenId: string, kind: string, key: string, value: Record<string, unknown> | null) =>
    request<ChatEntry>(`${project(id)}/screens/${encodeURIComponent(screenId)}/behaviors`, { kind, key, value }),
  setLink: (id: string, screenId: string, node: string, target: string | null) =>
    request<ChatEntry>(`${project(id)}/screens/${encodeURIComponent(screenId)}/links`, { node, target }),

  chatHistory: (id: string, screenId: string) => request<ChatEntry[]>(`${project(id)}/screens/${encodeURIComponent(screenId)}/chat`),
  chat: (id: string, screenId: string, message: string, selection: string | null, image: string | null = null, place: AiPlace = "chat") =>
    askAi<ChatEntry>(`${project(id)}/screens/${encodeURIComponent(screenId)}/chat`, { message, selection, image }, place),
  describeFidelity: (id: string, screenId: string, image: string) =>
    askAi<{ differences: { zone: string; description: string; importance: string }[] }>(`${project(id)}/screens/${encodeURIComponent(screenId)}/fidelity`, { image }),
  matchScreens: (id: string, images: Record<string, string>) => askAi<MatchResult>(`${project(id)}/match`, { images }),
  undo: (id: string, screenId: string, entryId: string) => request<ChatEntry>(`${project(id)}/screens/${encodeURIComponent(screenId)}/chat/${entryId}/undo`, {}),
  removeBehavior: (id: string, screenId: string, kind: string, key: string) =>
    request<ChatEntry>(`${project(id)}/screens/${encodeURIComponent(screenId)}/behaviors/${kind}/${encodeURIComponent(key)}`, undefined, "DELETE"),
  uploadData: (id: string, files: File[]) => uploadMany<{ analysis: AnalysisSummary | null; import_errors: ImportError[] }>(`${project(id)}/data`, files),
  writeData: (id: string, entity: string, records: Record<string, unknown>[]) => request<{ records: { id: string }[] }>(`${project(id)}/data/${encodeURIComponent(entity)}`, { records }, "PUT"),
  deleteData: (id: string, entity: string) => request<{ analysis: AnalysisSummary | null }>(`${project(id)}/data/${encodeURIComponent(entity)}`, undefined, "DELETE"),
  uploadLibrary: (id: string, files: File[]) => uploadMany<ProjectOverview>(`${project(id)}/library`, files),
  deleteLibraryFile: (id: string, fileId: string) => request<ProjectOverview>(`${project(id)}/library/files/${fileId}`, undefined, "DELETE"),
  deleteLibrary: (id: string) => request<ProjectOverview>(`${project(id)}/library`, undefined, "DELETE"),

  globalLibrary: () => request<GlobalLibrary | null>("/api/libraries/global"),
  uploadGlobalLibrary: (files: File[]) => uploadMany<{ library: GlobalLibrary; imported: number; import_errors: ImportError[] }>("/api/libraries/global", files),
  deleteGlobalLibraryFile: (fileId: string) => request<GlobalLibrary | null>(`/api/libraries/global/files/${fileId}`, undefined, "DELETE"),
  sharedReact: () => request<SharedReact>("/api/libraries/react"),
  addSharedReact: (files: { path: string; source: string; code: string }[]) => request<SharedReact>("/api/libraries/react/files", { files }),
  /** Without a path: all of them. */
  deleteSharedReact: (path?: string) => request<SharedReact>(`/api/libraries/react/files${path === undefined ? "" : `?path=${encodeURIComponent(path)}`}`, undefined, "DELETE"),
  deleteGlobalLibrary: () => request<null>("/api/libraries/global", undefined, "DELETE"),

  freeScreens: (id: string) => request<FreeScreensView>(`${project(id)}/free-screens`),
  createFreeScreen: (id: string, screen: { name: string; width: number; height: number }) => request<FreeScreensView>(`${project(id)}/free-screens`, screen),
  saveFreeScreen: (id: string, screen: FreeScreen) => request<FreeScreen>(`${project(id)}/free-screens/${screen.id}`, screen, "PUT"),
  saveAdded: (id: string, screenId: string, blocks: FreeBlock[]) => request<{ blocks: FreeBlock[] }>(`${project(id)}/added/${screenId}`, { blocks }, "PUT"),
  changeKept: (id: string, screenId: string, node: string, variable: string, value: string) => request<{ value: string | number }>(`${project(id)}/kept/${screenId}`, { node, variable, value }, "PUT"),
  changeText: (id: string, screenId: string, node: string, text: string) => request<{ text: string }>(`${project(id)}/texts/${screenId}`, { node, text }, "PUT"),
  setEditable: (id: string, screenId: string, node: string, on: boolean) => request<{ node: string }>(`${project(id)}/editable/${screenId}`, { node, on }, "PUT"),
  describeBlocks: (id: string, screenId: string, text: string) => askAi<{ blocks: FreeBlock[]; left_out: string[] }>(`${project(id)}/screens/${screenId}/describe`, { text }),
  deleteFreeScreen: (id: string, screenId: string) => request<FreeScreensView>(`${project(id)}/free-screens/${screenId}`, undefined, "DELETE"),
  react: (id: string) => request<ReactView>(`${project(id)}/react`),
  reactBundle: (id: string) => request<ReactBundle>(`${project(id)}/react/bundle`),
  reactSource: (id: string, path: string) => request<{ path: string; source: string }>(`${project(id)}/react/source?path=${encodeURIComponent(path)}`),
  writeReact: (id: string, wish: { text: string; path: string | null; source: string | null; error: string }) => askAi<{ source: string; reply: string; name: string }>(`${project(id)}/react/write`, wish, "react"),
  convertToReact: (id: string, key: string) => request<{ name: string; path: string; source: string; props: ReactLink["props"]; notes: string[] }>(`${project(id)}/react/convert/${encodeURIComponent(key)}`, {}),
  readReact: (id: string, path: string, source: string) => request<{ components: ReactComponentInfo[] }>(`${project(id)}/react/read`, { path, source }),
  addReactFiles: (id: string, files: { path: string; source: string; code: string }[]) => request<ReactView>(`${project(id)}/react/files`, { files }),
  deleteReactFile: (id: string, path: string) => request<ReactView>(`${project(id)}/react/files?path=${encodeURIComponent(path)}`, undefined, "DELETE"),
  setReactProps: (id: string, component: string, props: ReactProp[]) => request<ReactView>(`${project(id)}/react/components/${component}/props`, { props }, "PUT"),
  linkReact: (id: string, key: string, link: ReactLink) => request<ReactView>(`${project(id)}/react/links/${encodeURIComponent(key)}`, link, "PUT"),
  unlinkReact: (id: string, key: string) => request<ReactView>(`${project(id)}/react/links/${encodeURIComponent(key)}`, undefined, "DELETE"),

  structure: (id: string) => request<Structure>(`${project(id)}/structure`),
  tree: (id: string) => request<TreeView>(`${project(id)}/tree`),
  prototypeSettings: (id: string) => request<PrototypeSettingsView>(`${project(id)}/settings`),
  setPrototypeSettings: (id: string, change: Partial<PrototypeSettingsView["settings"]>) => request<PrototypeSettingsView>(`${project(id)}/settings`, change, "PUT"),
  setVariables: (id: string, variables: Record<string, unknown>[]) => request<PrototypeSettingsView>(`${project(id)}/variables`, { variables }, "PUT"),
  /** Turns on or off what ProtoLab does by itself: some behaviours of a screen, or a family everywhere. */
  setAutomatic: (id: string, change: { on: boolean } & ({ screen: string; ids: string[] } | { family: string })) => request<{ on: boolean }>(`${project(id)}/automatic`, change, "PUT"),
  history: (id: string) => request<HistoryView>(`${project(id)}/history`),
  undoChange: (id: string, expected?: string) => request<HistoryView & { label: string }>(`${project(id)}/undo`, expected ? { expected } : {}),
  redoChange: (id: string) => request<HistoryView & { label: string }>(`${project(id)}/redo`, {}),
  components: (id: string) => request<ComponentsView>(`${project(id)}/components`),
  updateComponent: (id: string, key: string, change: ComponentChange) => request<ComponentsView>(`${project(id)}/components/${encodeURIComponent(key)}`, change, "PATCH"),
  createTree: (id: string, origin: "mapline" | "frames" | "empty", replace = false) => request<TreeView & { auto_placed: number }>(`${project(id)}/tree`, { origin, replace }),
  deleteTree: (id: string) => request<TreeView>(`${project(id)}/tree`, undefined, "DELETE"),
  addCard: (id: string, card: { name: string; parent?: string | null; kind?: TreeCardKind; is_global?: boolean }) => request<TreeView>(`${project(id)}/tree/cards`, card),
  updateCard: (id: string, cardId: string, update: { name?: string; parent?: string; is_global?: boolean; kind?: TreeCardKind; before?: string }) =>
    request<TreeView>(`${project(id)}/tree/cards/${encodeURIComponent(cardId)}`, update, "PATCH"),
  deleteCard: (id: string, cardId: string) => request<TreeView>(`${project(id)}/tree/cards/${encodeURIComponent(cardId)}`, undefined, "DELETE"),
  place: (id: string, frame: string, card: string | null, role?: "screen" | "state" | "alt", state?: string) =>
    request<TreeView>(`${project(id)}/tree/place`, { frame, card, role, state }, "PUT"),
  renameState: (id: string, frame: string, name: string) => request<TreeView>(`${project(id)}/tree/states/${encodeURIComponent(frame)}`, { name }, "PUT"),
  acceptSuggestions: (id: string) => request<TreeView>(`${project(id)}/tree/suggestions`, {}),
  updateScreen: (id: string, screenId: string, update: ScreenUpdate) => request<Structure>(`${project(id)}/screens/${encodeURIComponent(screenId)}`, update, "PUT"),
  setStart: (id: string, screen: string | null) => request<Structure>(`${project(id)}/start`, { screen }, "PUT"),
  analyze: (id: string) => request<{ analysis: unknown }>(`${project(id)}/analyze`, {}),
  enrich: (id: string, screenId: string) =>
    request<{ screen: string; counts: Record<string, number>; dropped: string[] }>(`${project(id)}/screens/${encodeURIComponent(screenId)}/enrich`, {}),
  clearBehaviors: (id: string, screenId: string) => request<Structure>(`${project(id)}/screens/${encodeURIComponent(screenId)}/behaviors`, undefined, "DELETE"),

  /** The prototype as it is now; the screens that did not change since the last time are the same objects. */
  prototype: async (id: string): Promise<Model> => {
    const from = received?.id === id ? received : null;
    const { copy, ...sent } = await request<SentPrototype>(`${project(id)}/prototype?since=${from?.copy ?? ""}`);
    const model = mergePrototype(sent, from?.model ?? null);
    received = { id, copy, model };
    return model;
  },
  freeze: (id: string, label: string) => request<VersionInfo>(`${project(id)}/versions`, { label }),
  version: (id: string, versionId: string) => request<Model>(`${project(id)}/versions/${versionId}`),
  deleteVersion: (id: string, versionId: string) => request<VersionInfo[]>(`${project(id)}/versions/${versionId}`, undefined, "DELETE"),

  tests: (id: string) => request<TestsView>(`${project(id)}/tests`),
  createTest: (id: string, test: { name?: string; version_id: string; flow_id?: string | null }) => request<UserTest>(`${project(id)}/tests`, test),
  updateTest: (id: string, testId: string, change: Partial<Omit<UserTest, "id" | "flow">>) => request<UserTest>(`${project(id)}/tests/${testId}`, change, "PATCH"),
  deleteTest: (id: string, testId: string) => request<{ ok: boolean }>(`${project(id)}/tests/${testId}`, undefined, "DELETE"),
  sessions: (id: string, testId: string) => request<SessionSummary[]>(`${project(id)}/tests/${testId}/sessions`),
  synthesis: (id: string, testId: string) => request<Synthesis>(`${project(id)}/tests/${testId}/synthesis`),
  /** The files sent back by the participants. */
  comments: (id: string) => request<{ comments: ReviewComment[] }>(`${project(id)}/comments`),
  importComments: (id: string, files: File[]) => uploadMany<{ comments: ReviewComment[]; added: number; import_errors: ImportError[] }>(`${project(id)}/comments`, files),
  changeComment: (id: string, comment: { file: string; id: string }, change: { done?: boolean; removed?: boolean }) => request<{ comments: ReviewComment[] }>(`${project(id)}/comments/${comment.file}/${comment.id}`, change, "PATCH"),
  importResults: (id: string, files: File[]) => uploadMany<{ imported: { session: string; test: string; test_name: string; participant: string }[]; import_errors: ImportError[] }>(`${project(id)}/results`, files),
  session: (id: string, sessionId: string) => request<TestSession>(`${project(id)}/sessions/${sessionId}`),
  freshness: (id: string, testId: string) => request<{ changed: boolean }>(`${project(id)}/tests/${testId}/freshness`),
  updateSession: (id: string, sessionId: string, change: { participant?: string; task?: string; result?: string }) =>
    request<TestSession>(`${project(id)}/sessions/${sessionId}`, change, "PATCH"),
  deleteSession: (id: string, sessionId: string) => request<{ ok: boolean }>(`${project(id)}/sessions/${sessionId}`, undefined, "DELETE"),
  addNote: (id: string, sessionId: string, note: { kind: NoteKind; text: string; screen?: string | null }) => request<TestSession>(`${project(id)}/sessions/${sessionId}/notes`, note),
  deleteNote: (id: string, sessionId: string, noteId: string) => request<TestSession>(`${project(id)}/sessions/${sessionId}/notes/${noteId}`, undefined, "DELETE"),
};

export async function downloadExport(id: string, versionId?: string): Promise<void> {
  await download(`${project(id)}/export${versionId ? `?version=${encodeURIComponent(versionId)}` : ""}`, "prototype.html");
}

/** The test of a participant, as one file to send. */
export async function downloadTest(id: string, testId: string): Promise<void> {
  await download(`${project(id)}/tests/${testId}/export`, "test.html");
}

/** The prototype to send to someone who comments on it. */
export async function downloadReview(id: string): Promise<void> {
  await download(`${project(id)}/export-review`, "prototype-a-commenter.html");
}

/** The prototype as a React project (a zip). */
export async function downloadReact(id: string): Promise<void> {
  await download(`${project(id)}/export-react`, "prototype-react.zip");
}

async function download(path: string, fallback: string): Promise<void> {
  const response = await call(path);
  if (!response.ok) throw await parseError(response);
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallback;
  link.click();
  URL.revokeObjectURL(url);
}
