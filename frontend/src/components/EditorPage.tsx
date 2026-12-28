import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Component, Layers, ListChecks, Maximize2, MessageSquare, MousePointerClick, PanelLeftOpen, Pencil, Play, Plus, RotateCcw, X } from "lucide-react";
import { Player, ScaledFrame, inFormat, type PlayerHandle } from "../player/Player";
import type { Device, Model, PNode } from "../player/types";
import { api, downloadExport, downloadReact } from "../lib/api";
import { captureElement, compareWithReference } from "../lib/capture";
import { SCENARIOS } from "../player/TestShell";
import type { Scenario } from "../player/types";
import { ComparePanel, type CompareState } from "./editor/ComparePanel";
import type { ChatEntry, FreeBlock, HistoryView, LayoutOp, ProjectOverview, Structure } from "../lib/types";
import { ChatPanel } from "./editor/ChatPanel";
import { currentTarget, findNode, findParent } from "./editor/describe";
import { ScreensPanel } from "./editor/ScreensPanel";
import { LeadsTo } from "./editor/LeadsTo";
import { LayoutChanges, PropertiesPanel } from "./editor/PropertiesPanel";
import { readiness } from "./editor/readiness";
import { InteractionsPanel } from "./editor/SidePanels";
import { useToast } from "./Toasts";
import { ErrorBoundary } from "./ErrorBoundary";
import { TreePanel, type TreeTool } from "./editor/TreePanel";
import { ViewsBar, type ViewInfo } from "./editor/ViewsBar";
import { ScreenSettings } from "./editor/BlockSettings";
import { copy, drop, find, move, childrenOf, patch, placeOf, put, type Spot } from "./editor/blocks";
import { CanvasLayer, labelOf, rootOf, type CanvasHandle } from "./editor/CanvasLayer";
import { LinkTray } from "./editor/LinkTray";
import { Fold, Palette } from "./editor/Palette";
import { useBlocks } from "./editor/useBlocks";
import { ConfirmDialog } from "./ConfirmDialog";
import { NewFreeScreen } from "./editor/NewFreeScreen";
import { DataPanel } from "./editor/DataPanel";
import { navigate, parseRoute, useRoute, type ViewId } from "../lib/route";
import { usePersistentState } from "../lib/usePersistentState";
import { FileDrop } from "./ui";

// Loaded when opened: it brings the compiler of React components.
const ComponentsPanel = lazy(() => import("./editor/ComponentsPanel").then((module) => ({ default: module.ComponentsPanel })));

type Tab = "properties" | "add" | "chat" | "interactions";

/**
 * L'éditeur : les écrans à gauche, l'aperçu fidèle au centre (Éditer : on choisit, déplace, écrit et
 * relie sur l'écran même ; Essayer : le prototype fonctionne), et à droite ce qui règle l'élément
 * choisi, les blocs à ajouter, le chat et la liste des interactions. Les tests avec
 * des participants, et les versions figées, sont dans l'onglet Tests.
 */
export function EditorPage({ projectId, llmReady, vision, onTest, onSettings }: {
  projectId: string;
  llmReady: boolean;
  /** The model reads images: the chat sends a capture of the screen. */
  vision: boolean;
  onTest: (versionId: string | null) => void;
  onSettings: () => void;
}) {
  const toast = useToast();
  const player = useRef<PlayerHandle>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [structure, setStructure] = useState<Structure | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [mode, setMode] = useState<"edit" | "test">("edit");
  const [tool, setTool] = useState<TreeTool>(null);
  const [compare, setCompare] = useState<CompareState | null>(null);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [device, setDevice] = useState<Device>("auto");
  const [testVars, setTestVars] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const canvas = useRef<CanvasHandle>(null);
  const [linking, setLinking] = useState(false);
  const [linkOver, setLinkOver] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Closed on a free screen with nothing selected, where the blocks show by themselves.
  const [quiet, setQuiet] = useState(false);
  const [tab, setTab] = useState<Tab>("properties");
  const [history, setHistory] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [storedView, storeView] = usePersistentState<ViewId | "react">(`view:${projectId}`, "screens");
  const [storedScreen, storeScreen] = usePersistentState<string | null>(`screen:${projectId}`, null);
  const route = useRoute();
  // « React » was a view of its own, now part of « Composants ».
  const view: ViewId = route?.view ?? (storedView === "react" ? "components" : storedView);
  const screenId = route?.screen ?? storedScreen;
  const place = useRef({ view, screen: screenId });
  place.current = { view, screen: screenId };
  /** Shows a view, a screen. « replace »: without a step for the Back button. */
  const show = useCallback((change: { view?: ViewId; screen?: string | null }, replace = false) => {
    const next = { ...place.current, ...change };
    place.current = next;
    storeView(next.view);
    storeScreen(next.screen);
    // Something that ends after one has left the editor does not bring back to it.
    const now = parseRoute(window.location.hash);
    if (now?.page === "editor" && now.project === projectId) navigate({ page: "editor", project: projectId, ...next }, replace);
  }, [projectId, storeView, storeScreen]);
  const setView = useCallback((next: ViewId) => show({ view: next }), [show]);
  useEffect(() => {
    storeView(view);
    if (screenId) storeScreen(screenId);
  }, [view, screenId, storeView, storeScreen]);
  // The left column can be folded, to leave the room to a wide screen.
  const [column, setColumn] = usePersistentState("screens-column", true);
  const [fullSize, setFullSize] = usePersistentState("preview-full", false);
  const [room, setRoom] = useState(0);
  // Mode direct: a project fed by the Figma plugin opens on its prototype, ready to test.
  const openedDirect = useRef(false);
  const [changes, setChanges] = useState<HistoryView>({ undo: [], redo: [] });
  // Bumped after « Annuler » : the views that keep their own copy reload it.
  const [revision, setRevision] = useState(0);
  const [componentsTodo, setComponentsTodo] = useState(0);

  const reload = useCallback(async () => {
    const [overview, loadedStructure, loadedModel] = await Promise.all([api.project(projectId), api.structure(projectId), api.prototype(projectId)]);
    setProject(overview);
    if (overview.direct && !openedDirect.current) {
      openedDirect.current = true;
      // The first time only: then the editor reopens where it was left.
      const seen = `protolab:v1:direct-opened:${projectId}`;
      try {
        if (window.localStorage.getItem(seen) === null) {
          window.localStorage.setItem(seen, "1");
          show({ view: "screens" }, true);
          setMode("test");
        }
      } catch {
        // No storage (private window): open as usual.
      }
    }
    setStructure(loadedStructure);
    setModel(loadedModel);
    const current = place.current.screen;
    show({ screen: current && loadedModel.screens.some((s) => s.id === current) ? current : loadedModel.start ?? loadedModel.screens[0]?.id ?? null }, true);
    api.history(projectId).then(setChanges).catch(() => undefined);
  }, [projectId, show]);

  useEffect(() => {
    if (view === "components") return;
    api.components(projectId)
      .then((loaded) => setComponentsTodo(loaded.items.filter((item) => item.used && !item.reviewed && item.missing_states.length).length))
      .catch(() => undefined);
  }, [projectId, view, revision]);

  const stepHistory = useCallback(async (backwards: boolean, expected?: string) => {
    try {
      const result = backwards ? await api.undoChange(projectId, expected) : await api.redoChange(projectId);
      toast("info", `${backwards ? "Annulé" : "Rétabli"} : ${result.label}`);
      await reload();
      setRevision((value) => value + 1);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  }, [projectId, reload, toast]);

  /** After a deletion: the message says it, with « Annuler » beside. */
  const removed = useCallback(async (message: string) => {
    const last = (await api.history(projectId).catch(() => null))?.last;
    toast("info", message, last ? { label: "Annuler", run: () => void stepHistory(true, last) } : undefined);
  }, [projectId, stepHistory, toast]);

  useEffect(() => {
    reload().catch((error: Error) => toast("error", error.message));
  }, [reload, toast]);

  useEffect(() => {
    setSelected(null);
    setLinking(false);
    setCompare(null);
    if (!screenId) return setHistory([]);
    api.chatHistory(projectId, screenId).then(setHistory).catch(() => setHistory([]));
  }, [projectId, screenId]);

  const screen = model?.screens.find((item) => item.id === screenId) ?? null;
  const shownWidth = screen ? inFormat(screen, device).width : 390;
  /** The element selected, as it is now on the screen. */
  const selection = useMemo(() => findNode(screen?.root, selected), [screen, selected]);
  const setSelection = useCallback((node: PNode | null) => setSelected(node?.id ?? null), []);
  const blocks = useBlocks(projectId, model, screen, reload);
  const names = useMemo(() => new Map((model?.screens ?? []).map((item) => [item.id, item.name])), [model]);

  // The preview and the address follow each other: a link followed while trying changes the address,
  // the Back button changes the preview.
  const playerScreen = useRef<string | null>(null);
  const onScreenChange = useCallback((id: string) => {
    playerScreen.current = id;
    if (id !== place.current.screen) show({ screen: id }, true);
  }, [show]);
  useEffect(() => {
    if (screenId && player.current && playerScreen.current !== screenId) player.current.goTo(screenId);
  }, [screenId, model]);
  const pick = (id: string) => show({ view: "screens", screen: id });

  // How wide the preview can be: « Ajuster » and « 100 % » only show for a screen wider than that.
  const frame = useRef<HTMLDivElement>(null);
  const loaded = Boolean(model);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [loaded, view]);

  const openFree = async (id: string) => {
    await reload();
    show({ view: "screens", screen: id });
    setMode("edit");
  };

  const setBehavior = async (kind: string, key: string, value: Record<string, unknown> | null) => {
    if (!screenId) return;
    try {
      const entry = await api.setBehavior(projectId, screenId, kind, key, value);
      setHistory((items) => [...items, entry]);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  /** Ctrl+Z (⌘Z) annule le dernier changement du projet, Ctrl+Maj+Z ou Ctrl+Y le rétablit, hors des champs de saisie. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const redo = (key === "z" && event.shiftKey) || key === "y";
      if (key !== "z" && key !== "y") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable=true]"))) return;
      if (redo ? !changes.redo.length : !changes.undo.length) return;
      event.preventDefault();
      void stepHistory(!redo);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const setLink = async (target: string | null) => {
    if (!screenId || !selection) return;
    try {
      await blocks.flush();
      const entry = await api.setLink(projectId, screenId, selection.id, target);
      setHistory((items) => [...items, entry]);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  /** The arrow left on a screen; on « Nouvel écran », an empty one of the same size, named after the element. */
  const linkTo = async (target: string) => {
    setLinking(false);
    if (target !== "new" || !screen) return setLink(target);
    try {
      const name = labelOf(selection);
      const created = await api.createFreeScreen(projectId, { name, width: screen.width, height: screen.height });
      const id = created.screens.find((item) => item.id === created.created)?.screen;
      if (!id) return;
      await setLink(id);
      toast("success", `Écran « ${name} » créé et relié.`, { label: "L’ouvrir", run: () => show({ view: "screens", screen: id }) });
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  // --- Blocks and layers, changed on the screen or in the panel ---

  const block = find(blocks.list, selected ? rootOf(selected) : null);
  const layout = async (node: string, op: LayoutOp, after?: string | null) => {
    if (!screenId) return;
    try {
      await blocks.flush();
      await api.changeLayout(projectId, screenId, node, op, after);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const write = async (node: string, text: string) => {
    if (!screenId) return;
    try {
      await blocks.flush();
      await api.changeText(projectId, screenId, node, text);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const setEditable = async (node: string, on: boolean) => {
    if (!screenId) return;
    try {
      await blocks.flush();
      // The field can be the box around the text that was selected.
      const field = (await api.setEditable(projectId, screenId, node, on)).node;
      await reload();
      setSelected(field);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const putBlock = (item: FreeBlock, spot: Spot, created = false) => {
    // The palette stays: one often adds several blocks.
    if (created) setTab("add");
    blocks.set(put(blocks.list, item, spot, blocks.root));
    setSelected(item.id);
  };
  const addBlock = (item: FreeBlock) => {
    const spot = canvas.current?.spotAfter(selected);
    if (spot) putBlock(item, spot, true);
  };
  const describe = async (text: string): Promise<boolean> => {
    if (!screenId) return false;
    try {
      const answer = await api.describeBlocks(projectId, screenId, text);
      let list = blocks.list;
      let spot = canvas.current?.spotAfter(selected) ?? null;
      for (const item of answer.blocks) {
        if (!spot) return false;
        list = put(list, item, spot, blocks.root);
        spot = { ...spot, after: item.id, ...(spot.y !== undefined ? { y: spot.y + 64 } : {}) };
      }
      blocks.set(list);
      if (answer.left_out.length) toast("info", `Laissé de côté, faute de composant : ${answer.left_out.join(", ")}.`);
      return true;
    } catch (error) {
      toast("error", (error as Error).message);
      return false;
    }
  };
  const step = (by: -1 | 1) => {
    if (!selection || !screen?.root) return;
    if (!block) return void layout(selection.id, by < 0 ? "up" : "down");
    const at = placeOf(blocks.list, block.id);
    if (screen.free || at?.parent) {
      const to = at!.index + by;
      if (to < 0 || to >= childrenOf(blocks.list, at!.parent).length) return;
      return blocks.set(move(blocks.list, block.id, { parent: at!.parent, index: by > 0 ? to + 1 : to }));
    }
    // Among the layers of Figma around it.
    const parent = findParent(screen.root, block.id);
    const siblings = (parent?.children ?? []).map((child) => child.id);
    const index = siblings.indexOf(block.id);
    if (!parent || index + by < 0 || index + by >= siblings.length) return;
    putBlock(block, { container: parent.id, after: by < 0 ? siblings[index - 2] ?? null : siblings[index + 1], ...(block.x !== undefined ? { x: block.x, y: block.y } : {}) });
  };
  const duplicate = () => {
    if (!selection) return;
    if (!block) return void layout(selection.id, "duplicate");
    const twin = copy(block);
    const at = placeOf(blocks.list, block.id);
    const container = at?.parent ?? blocks.root ?? block.in;
    if (container) putBlock(twin, { container, after: block.id, ...(twin.x !== undefined ? { x: twin.x, y: twin.y } : {}) });
  };
  const discard = () => {
    if (!selection || !screen?.root || selection.id === screen.root.id) return;
    if (block) {
      blocks.set(drop(blocks.list, block.id));
      return setSelected(null);
    }
    const copied = selection.id.includes("~c");
    const hidden = Boolean(selection.layout_hidden);
    void layout(selection.id, copied ? "unduplicate" : hidden ? "show" : "hide").then(() => {
      if (copied) setSelected(null);
      else if (!hidden) void removed(`« ${labelOf(selection)} » masqué.`);
    });
  };
  const resetLayout = async () => {
    if (!screenId) return;
    try {
      await blocks.flush();
      await api.resetLayout(projectId, screenId);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const placeFreely = (free: boolean) => {
    if (!block) return;
    if (!free) {
      const { x: _x, y: _y, ...flowing } = block;
      return blocks.set(blocks.list.map((item) => (item.id === block.id ? flowing : item)));
    }
    const own = canvas.current?.boxOf(block.id);
    blocks.set(patch(blocks.list, block.id, { x: own?.x ?? 24, y: own?.y ?? 24, ...(block.width === "fill" && own ? { width: own.width } : {}) }));
  };

  /** Suppr retire l'élément choisi, Alt + flèche le déplace, Échap le quitte. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (mode !== "edit" || view !== "screens" || !selection || linking || event.ctrlKey || event.metaKey || target?.closest("input, textarea, select, button, [role=dialog], [role=alertdialog]")) return;
      if (event.key === "Delete" || event.key === "Backspace") discard();
      else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowLeft")) step(-1);
      else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowRight")) step(1);
      else if (event.key === "Escape") setSelected(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const send = async (message: string): Promise<boolean> => {
    if (!screenId) return false;
    setBusy("chat");
    try {
      const element = vision ? preview.current?.querySelector<HTMLElement>(".pl-root") : null;
      const image = element ? await captureElement(element) : null;
      const entry = await api.chat(projectId, screenId, message, selection?.id ?? null, image);
      setHistory((items) => [...items, entry]);
      if (entry.changes.length) await reload();
      return true;
    } catch (error) {
      toast("error", (error as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const undo = async (entry: ChatEntry) => {
    if (!screenId) return;
    try {
      const updated = await api.undo(projectId, screenId, entry.id);
      setHistory((items) => items.map((item) => (item.id === updated.id ? updated : item)));
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  const exportAs = async (what: "html" | "react") => {
    setBusy("export:draft");
    try {
      await (what === "react" ? downloadReact(projectId) : downloadExport(projectId));
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!project || !structure || !model) return <main className="px-7 py-12 text-ink-muted">Chargement du projet…</main>;

  if (!model.screens.length && view !== "components") {
    return (
      <main className="mx-auto flex max-w-[760px] flex-col gap-6 px-4 py-16 sm:px-7">
        <div className="flex flex-col gap-2">
          <h1 className="text-[28px] font-bold text-ink">{project.name}</h1>
          <p className="text-[15px] leading-normal text-ink-muted">
            Déposez le JSON Figma d’un écran, de plusieurs, ou d’une page entière, tel que produit par votre script. Les écrans s’affichent tels quels ; vous décrivez ensuite dans le chat ce que fait chaque élément.
          </p>
        </div>
        <FileDrop
          accept=".json,application/json"
          multiple
          folder
          label="Déposez vos maquettes (export Figma .json)"
          busy={busy === "figma"}
          onFiles={async (files) => {
            setBusy("figma");
            try {
              await api.uploadFigma(projectId, files);
              await reload();
            } catch (error) {
              toast("error", (error as Error).message);
            } finally {
              setBusy(null);
            }
          }}
        />
        <p className="text-[13px] text-ink-subtle">
          Conseil : ajoutez <code>geometry=paths</code> à la requête de votre script pour récupérer les icônes, et exportez aussi votre bibliothèque pour les états des composants.
        </p>
        <div className="flex flex-col gap-3 border-t border-line pt-6">
          <h2 className="text-[17px] font-bold text-ink">Ou sans maquette</h2>
          <p className="text-sm leading-normal text-ink-muted">Créez un écran à la taille de votre choix, avec des blocs simples, votre bibliothèque ou vos composants React.</p>
          <div className="flex flex-wrap items-start gap-3">
            <NewFreeScreen projectId={projectId} llmReady={llmReady} onCreated={openFree} />
            <button type="button" className="btn-secondary" onClick={() => setView("components")}>
              <Component className="h-4 w-4" aria-hidden />
              Importer ou régler des composants
            </button>
          </div>
        </div>
      </main>
    );
  }

  const editing = mode !== "test";
  const warnings = readiness(model, project.images?.missing_count ?? 0).filter((issue) => issue.level === "warning").length;
  const fitting = room > 0 && shownWidth > room ? room / shownWidth : 1;

  const treeTodo = structure.source === "tree"
    ? structure.screens.filter((item) => !item.excluded && (item.kind === "figma_only" || (item.kind === "deduced" && !item.mapline?.extra_kind))).length
    : 0;
  const views: ViewInfo[] = project.direct ? [
    { id: "screens", label: "Écrans", todo: 0 },
    { id: "tree", label: "Arbre", todo: warnings },
    { id: "data", label: "Données", todo: 0 },
  ] : [
    { id: "screens", label: "Écrans", todo: 0 },
    { id: "tree", label: "Arbre", todo: warnings || treeTodo },
    { id: "components", label: "Composants", todo: componentsTodo },
  ];
  // Beside the preview only when it has something to say: a selected element, or a tab one asked for.
  // A free screen shows its blocks as long as nothing is selected.
  const shownTab: Tab | null = tab === "properties" || (tab === "add" && !editing)
    ? (!editing ? null : selection ? "properties" : screen?.free && !quiet ? "add" : null)
    : tab;
  const panel = shownTab !== null;
  const closePanel = () => {
    setTab("properties");
    setSelected(null);
    setQuiet(true);
  };
  /** A click selects a whole block, not one of its layers (a double click goes inside). */
  const choose = (node: PNode | null) => {
    const own = node && find(blocks.list, rootOf(node.id));
    setSelected(own ? own.id : node?.id ?? null);
    setQuiet(false);
    if (node && tab !== "chat") setTab("properties");
  };

  const toolbar = (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
          <h1 className="min-w-0 flex-[1_1_160px] truncate text-base font-bold text-ink">{screen?.name ?? "Écran"}</h1>
          <div className="inline-flex h-10 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Mode">
            {(["edit", "test"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  setSelection(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium ${mode === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}
              >
                {value === "edit" ? <Pencil className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
                {value === "edit" ? "Éditer" : "Essayer"}
              </button>
            ))}
          </div>
          {editing && screen?.root && (
            <button type="button" className={`btn-ghost btn-sm ${shownTab === "add" ? "bg-accent-soft text-accent-ink" : ""}`} aria-pressed={shownTab === "add"} onClick={() => (shownTab === "add" ? closePanel() : setTab("add"))}>
              <Plus className="h-4 w-4" aria-hidden />
              Blocs
            </button>
          )}
          {!editing && (model.profiles?.length ?? 0) > 0 && (
            <select aria-label="Profil de test" className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={profile ?? ""} onChange={(event) => setProfile(event.target.value || null)}>
              <option value="">Sans profil</option>
              {model.profiles!.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
          {!editing && (
            <select aria-label="Scénario de test" className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={scenario} onChange={(event) => setScenario(event.target.value as Scenario)}>
              {SCENARIOS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
          {model.screens.some((item) => item.alt) && (
            <select aria-label="Format" className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={device} onChange={(event) => setDevice(event.target.value as Device)}>
              <option value="auto">Format selon la largeur</option>
              <option value="mobile">Mobile</option>
              <option value="desktop">Desktop</option>
            </select>
          )}
          {!editing && (model.variables ?? []).map((variable) => (
            variable.type === "number" ? (
              <label key={variable.name} className="flex items-center gap-1.5 text-[13px] text-ink-muted">
                {variable.label}
                <input type="number" className="input-area h-9 w-20 py-0 text-[13px]" value={testVars[variable.name] ?? String(variable.initial)} onChange={(event) => {
                  setTestVars({ ...testVars, [variable.name]: event.target.value });
                  player.current?.setVariable(variable.name, Number(event.target.value));
                }} />
              </label>
            ) : (
              <select key={variable.name} aria-label={variable.label} className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={testVars[variable.name] ?? String(variable.initial)} onChange={(event) => {
                setTestVars({ ...testVars, [variable.name]: event.target.value });
                player.current?.setVariable(variable.name, variable.type === "bool" ? event.target.value === "true" : event.target.value);
              }}>
                {variable.type === "bool"
                  ? <><option value="true">{variable.label} : oui</option><option value="false">{variable.label} : non</option></>
                  : variable.options.map((option) => <option key={option} value={option}>{variable.label} : {option}</option>)}
              </select>
            )
          ))}
          {!editing && (
            <button type="button" className="btn-ghost btn-sm" onClick={() => { setTestVars({}); player.current?.reset(); }}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              Réinitialiser
            </button>
          )}
          {fitting < 1 && (
            <div className="inline-flex h-9 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Taille de l’aperçu">
              {([[false, "Ajuster", `Tout l’écran, à ${Math.round(fitting * 100)} %`], [true, "100 %", "Taille réelle, à faire défiler"]] as const).map(([value, label, title]) => (
                <button key={label} type="button" aria-pressed={fullSize === value} title={title} onClick={() => setFullSize(value)}
                  className={`rounded-lg px-2.5 text-[13px] font-medium ${fullSize === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>{label}</button>
              ))}
            </div>
          )}
          {screen?.reference && (
            <button
              type="button"
              className={`nn-icon-btn ${compare ? "bg-accent-soft text-accent-ink" : ""}`}
              aria-pressed={Boolean(compare)}
              onClick={() => setCompare(compare ? null : { mode: "overlay", opacity: 50, highlight: null })}
              title="Comparer à la maquette Figma"
              aria-label="Comparer à la maquette Figma"
            >
              <Layers className="h-4 w-4" aria-hidden />
            </button>
          )}
          <button type="button" className="nn-icon-btn" onClick={() => onTest(null)} title="Essayer en plein écran" aria-label="Essayer en plein écran">
            <Maximize2 className="h-4 w-4" aria-hidden />
          </button>
          {([["chat", "Chat", MessageSquare], ["interactions", "Interactions de l’écran", ListChecks]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" className={`${value === "chat" ? "btn-ghost btn-sm" : "nn-icon-btn"} ${shownTab === value ? "bg-accent-soft text-accent-ink" : ""}`} aria-pressed={shownTab === value} title={value === "chat" ? undefined : label} aria-label={label}
              onClick={() => setTab(tab === value ? "properties" : value)}>
              <Icon className="h-4 w-4" aria-hidden />
              {value === "chat" && label}
            </button>
          ))}
        </div>
  );

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col lg:h-[calc(100vh-64px)]">
    <ViewsBar
      projectId={projectId}
      views={views}
      current={view}
      onView={(next) => {
        // « Écrans » again, from a test: back to the screen being built.
        if (next === "screens" && view === "screens") {
          setMode("edit");
          setSelection(null);
        }
        setView(next);
      }}
      onTodo={(next) => {
        setView(next);
        if (next === "tree" && warnings) setTool("readiness");
      }}
      history={changes}
      onUndo={() => void stepHistory(true)}
      onRedo={() => void stepHistory(false)}
      onChanged={reload}
      onExport={(what) => void exportAs(what)}
      exporting={busy === "export:draft"}
    />
    {view === "tree" ? (
      <TreePanel
        key={`tree-${revision}`}
        projectId={projectId}
        model={model}
        structure={structure}
        direct={Boolean(project.direct)}
        llmReady={llmReady}
        vision={vision}
        missingImages={project.images?.missing_count ?? 0}
        tool={tool}
        onTool={setTool}
        onOpen={pick}
        onOpenNode={(target, nodeId) => {
          pick(target);
          setMode("edit");
          if (nodeId) {
            const root = model.screens.find((item) => item.id === target)?.root;
            window.setTimeout(() => choose(findNode(root, nodeId)), 80);
            setTab("properties");
          }
        }}
        onRemoved={removed}
        onChanged={reload}
      />
    ) : view === "components" ? (
      <Suspense fallback={<p className="p-6 text-sm text-ink-muted">Chargement…</p>}>
        <ComponentsPanel key={`components-${revision}`} projectId={projectId} model={model} onChanged={reload} onRemoved={removed} />
      </Suspense>
    ) : view === "data" ? (
      <main className="min-h-0 flex-1 overflow-y-auto">
        <DataPanel key={`data-${revision}`} project={project} model={model} llmReady={llmReady} onChanged={reload} />
      </main>
    ) : (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      {!column ? (
        <div className="flex border-b border-line bg-surface p-1.5 lg:border-b-0 lg:border-r">
          <button type="button" className="nn-icon-btn" aria-expanded={false} aria-label="Afficher la liste des écrans" title="Afficher la liste des écrans" onClick={() => setColumn(true)}>
            <PanelLeftOpen className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : <aside className="border-b border-line bg-surface lg:w-[260px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <ScreensPanel
          project={project}
          structure={structure}
          current={screenId}
          onPick={pick}
          onFold={() => setColumn(false)}
          onRemoved={removed}
          onChanged={reload}
          onFree={openFree}
          linkOver={linkOver}
          llmReady={llmReady}
        />
      </aside>}

      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {toolbar}

        {compare && screen?.reference && (
          <ComparePanel
            state={compare}
            vision={vision}
            onChange={setCompare}
            onClose={() => setCompare(null)}
            onMeasure={async () => {
              setSelection(null);
              await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
              const element = preview.current?.querySelector<HTMLElement>(".pl-root");
              if (!element || !screen.reference) return null;
              try {
                const result = await compareWithReference(element, screen.reference);
                setCompare((current) => (current ? { ...current, highlight: result.highlight, mode: "highlight" } : current));
                return result.percent;
              } catch (error) {
                toast("error", (error as Error).message);
                return null;
              }
            }}
            onDescribe={async () => {
              setSelection(null);
              await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
              const element = preview.current?.querySelector<HTMLElement>(".pl-root");
              const image = element ? await captureElement(element) : null;
              if (!image || !screenId) return null;
              try {
                return (await api.describeFidelity(projectId, screenId, image)).differences;
              } catch (error) {
                toast("error", (error as Error).message);
                return null;
              }
            }}
          />
        )}

        <div className="min-h-0 flex-1 overflow-x-auto bg-surface-2 p-4 sm:p-6 lg:overflow-auto">
          <div ref={frame} className="flex flex-col gap-2">
          <div ref={preview} onPointerDown={editing ? (event) => canvas.current?.onPointerDown(event) : undefined} onDoubleClick={editing ? (event) => canvas.current?.onDoubleClick(event) : undefined}
            className={`${editing ? "select-none " : ""}relative mx-auto w-full shrink-0 overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.10),0_1px_2px_rgba(16,24,40,.06)]`} style={fullSize ? { width: shownWidth } : { maxWidth: shownWidth }}>
            <ScaledFrame width={shownWidth}>
              <ErrorBoundary resetKey={`${screenId}:${model.generated_at}`}>
              <Player
                key={editing ? "edit" : `test:${profile}`}
                ref={player}
                model={model}
                device={device}
                profile={profile}
                scenario={editing ? "normal" : scenario}
                initialScreen={screenId}
                mode={editing ? "edit" : "test"}
                selected={selection?.id ?? null}
                onSelect={choose}
                onScreenChange={onScreenChange}
              />
              </ErrorBoundary>
            </ScaledFrame>
            {screen?.free && editing && blocks.view && !blocks.list.length && <p className="pointer-events-none absolute inset-x-6 top-1/3 text-center text-sm text-[#475467]">Écran vide : glissez un bloc ici, ou cliquez-le.</p>}
            {editing && screen?.root && (
              <CanvasLayer
                ref={canvas}
                preview={preview}
                screen={screen}
                blocks={blocks.list}
                free={blocks.root}
                selected={selection?.id ?? null}
                linking={linking}
                onSelect={(id) => {
                  setSelected(id);
                  if (tab !== "chat") setTab("properties");
                }}
                onPut={putBlock}
                onShift={(id, x, y) => blocks.set(patch(blocks.list, id, { x, y }))}
                onReorder={(id, after) => void layout(id, "after", after)}
                onWrite={(id, text) => void write(id, text)}
                onLinking={setLinking}
                onOver={setLinkOver}
                onLink={(target) => void linkTo(target)}
              />
            )}
            {compare && screen?.reference && (
              <img
                src={compare.mode === "highlight" && compare.highlight ? compare.highlight : screen.reference}
                alt=""
                aria-hidden
                className="pointer-events-none absolute left-0 top-0 w-full"
                style={{ opacity: compare.mode === "overlay" ? compare.opacity / 100 : 1, mixBlendMode: compare.mode === "difference" ? "difference" : "normal" }}
              />
            )}
          </div>
          <p className="flex items-center justify-center gap-1.5 text-center text-[13px] text-ink-subtle">
            {editing ? <MousePointerClick className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
            {editing
              ? "Cliquez un élément pour le régler, glissez-le pour le déplacer, double-cliquez un texte pour l’écrire."
              : "Le prototype fonctionne comme pour un participant : saisissez, cliquez, naviguez."}
          </p>
          </div>
        </div>
        {linking && screen && selection && (
          <LinkTray model={model} screen={screen} label={labelOf(selection)} target={currentTarget(screen, selection)} over={linkOver} onPick={(target) => void linkTo(target)} onClose={() => setLinking(false)} />
        )}
      </main>

      {panel && <aside className="flex min-h-[520px] flex-col border-t border-line bg-surface lg:h-full lg:w-[380px] lg:shrink-0 lg:border-l lg:border-t-0" aria-label="Propriétés, chat et interactions">
        <div className="flex items-center gap-1 border-b border-line px-3">
          <div className="flex items-center gap-1" role="tablist" aria-label="Panneau">
          {(
            [
              ...(selection && editing ? [["properties", "Propriétés"] as const] : []),
              ...(editing && screen?.root ? [["add", "Blocs"] as const] : []),
              ["chat", "Chat"] as const,
              ["interactions", "Interactions"] as const,
            ]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={shownTab === value}
              onClick={() => setTab(value)}
              className={`border-b-2 px-2.5 py-3 text-sm font-medium ${shownTab === value ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
          </div>
          <button type="button" className="nn-icon-btn ml-auto" aria-label="Fermer le panneau" title="Fermer" onClick={closePanel}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {shownTab === "properties" && screen && selection && (
          <PropertiesPanel
            model={model}
            screen={screen}
            node={selection}
            editing={block && blocks.view ? {
              block, list: blocks.list, view: blocks.view, top: !placeOf(blocks.list, block.id)?.parent,
              onChange: (update, now) => blocks.set(patch(blocks.list, block.id, update), now ?? false),
              onParent: screen.free ? (parent) => blocks.set(move(blocks.list, block.id, { parent, index: childrenOf(blocks.list, parent).length })) : undefined,
              onPlace: placeFreely,
            } : null}
            onSelect={(node) => {
              setMode("edit");
              setSelection(node);
            }}
            onSet={(kind, key, value) => setBehavior(kind, key, value)}
            onText={write}
            onEditable={setEditable}
            onStep={step}
            onDuplicate={duplicate}
            onRemove={discard}
            onResetLayout={resetLayout}
          />
        )}
        {shownTab === "add" && screen && (
          <Palette view={blocks.view} list={blocks.list} selected={selected ? rootOf(selected) : null}
            onAdd={addBlock}
            onDrag={(event, item, label) => canvas.current?.drag(event, item, label)}
            onSelect={(id) => {
              setSelected(id);
              setTab("properties");
            }}
            onReact={() => setView("components")}
            onDescribe={llmReady ? describe : undefined}>
            {blocks.free && (
              <Fold title="Réglages de l’écran">
                <ScreenSettings screen={blocks.free} onChange={blocks.setFree} onDelete={() => setDeleting(true)} />
              </Fold>
            )}
            <LayoutChanges screen={screen} onReset={resetLayout} />
          </Palette>
        )}
        {tab === "chat" && (
          <ChatPanel
            history={history}
            selection={selection}
            selectionTools={screen && selection && editing ? <LeadsTo model={model} screen={screen} node={selection} onSet={setLink} /> : null}
            onClearSelection={() => setSelection(null)}
            onSend={send}
            onUndo={undo}
            busy={busy === "chat"}
            llmReady={llmReady}
            onSettings={onSettings}
            hasScreen={Boolean(screen?.root)}
          />
        )}
        {tab === "interactions" && (
          <InteractionsPanel
            screen={screen}
            names={names}
            profiles={new Map((model.profiles ?? []).map((item) => [item.id, item.name]))}
            selected={selection?.id ?? null}
            onSelect={(id) => {
              setMode("edit");
              setSelection(findNode(screen?.root, id));
            }}
            onRemove={async (row) => {
              if (!screenId || row.kind === "figma") return;
              try {
                const entry = await api.removeBehavior(projectId, screenId, row.kind, row.key);
                setHistory((items) => [...items, entry]);
                await reload();
              } catch (error) {
                toast("error", (error as Error).message);
              }
            }}
          />
        )}
      </aside>}
      <ConfirmDialog open={deleting && Boolean(blocks.free)} title={`Supprimer « ${blocks.free?.name ?? ""} » ?`} confirmLabel="Supprimer l’écran" onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          setDeleting(false);
          if (!blocks.free) return;
          try {
            await blocks.flush();
            await api.deleteFreeScreen(projectId, blocks.free.id);
            await reload();
            void removed(`« ${blocks.free.name} » supprimé.`);
          } catch (error) {
            toast("error", (error as Error).message);
          }
        }}>
        L’écran et ses blocs disparaissent du prototype. « Annuler » (Ctrl+Z) les fait revenir.
      </ConfirmDialog>
    </div>
    )}
    </div>
  );
}
