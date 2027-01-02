import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, PanelLeftOpen, Plus, TriangleAlert, X } from "lucide-react";
import { Player, ScaledFrame, inFormat, type PlayerHandle } from "../player/Player";
import type { Action, Device, Model, PNode, Screen } from "../player/types";
import { useLatest } from "../lib/aiCalls";
import { api, downloadExport, downloadReact, downloadReview } from "../lib/api";
import { plural } from "../lib/files";
import { captureElement, compareWithReference } from "../lib/capture";
import { ComparePanel, type CompareState } from "./editor/ComparePanel";
import { FidelityPanel } from "./editor/FidelityPanel";
import type { ChatEntry, FreeBlock, HistoryView, LayoutOp, LinkIdea, ProjectOverview, ReviewComment, Structure } from "../lib/types";
import { ChatDock } from "./editor/ChatDock";
import { currentTarget, findNode, findParent, wiredTargets, withLink, withNode } from "./editor/describe";
import { cutBy, type Cut } from "./editor/cut";
import { brought, giversOf } from "./editor/kept";
import { LinkBanner } from "./editor/LinkBanner";
import { ScreensPanel } from "./editor/ScreensPanel";
import { LayoutChanges, PropertiesPanel } from "./editor/PropertiesPanel";
import { readiness } from "./editor/readiness";
import { AutomaticFamilies } from "./editor/Automatic";
import { PrototypeSettings } from "./editor/PrototypeSettings";
import { InteractionsPanel } from "./editor/SidePanels";
import { useToast } from "./Toasts";
import { ErrorBoundary } from "./ErrorBoundary";
import { TreePanel, type TreeTool } from "./editor/TreePanel";
import { EditorActions } from "./editor/EditorActions";
import { BlockLook, ScreenSettings } from "./editor/BlockSettings";
import { KIND_LABEL, copy, drop, find, move, childrenOf, patch, placeOf, put, type Spot } from "./editor/blocks";
import { CanvasLayer, labelOf, rootOf, type CanvasHandle } from "./editor/CanvasLayer";
import { LinkTray } from "./editor/LinkTray";
import { Fold, Palette } from "./editor/Palette";
import { useBlocks } from "./editor/useBlocks";
import { ConfirmDialog } from "./ConfirmDialog";
import { LinkMap } from "./editor/LinkMap";
import { BatchPanel, ReadinessPanel } from "./editor/ToolsPanels";
import { FigmaStart } from "./FigmaStart";
import { FirstScreen } from "./editor/NewFreeScreen";
import { CommentsPanel } from "./editor/CommentsPanel";
import { DataPanel } from "./editor/DataPanel";
import { navigate, parseRoute, useRoute, type ViewId } from "../lib/route";
import { loadFonts, missingFonts } from "../player/fonts";
import { usePersistentState } from "../lib/usePersistentState";

// Loaded when opened: it brings the compiler of React components.
const ComponentsPanel = lazy(() => import("./editor/ComponentsPanel").then((module) => ({ default: module.ComponentsPanel })));

/** What the right panel shows instead of what suits the selection. */
type Aside = "add" | "behavior" | null;

/**
 * L'éditeur : les écrans à gauche ; au centre l'écran, sur lequel on choisit, déplace, écrit et relie,
 * et la ligne pour demander une modification à l'IA ; à droite les blocs à ajouter, ou les réglages de
 * l'élément choisi. « Essayer » ouvre le prototype en plein écran. L'arbre et les composants s'ouvrent
 * à la place de l'écran, et y ramènent. Les tests avec des participants sont dans l'onglet Tests.
 */
export function EditorPage({ projectId, bar, llmReady, vision, onTry, onSettings }: {
  projectId: string;
  /** The place of the editor's buttons, in the bar of the app. */
  bar: HTMLElement | null;
  llmReady: boolean;
  /** The model reads images: the chat sends a capture of the screen. */
  vision: boolean;
  /** Opens the prototype in full screen, on a screen. */
  onTry: (screenId: string | null) => void;
  onSettings: () => void;
}) {
  const toast = useToast();
  const player = useRef<PlayerHandle>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [structure, setStructure] = useState<Structure | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [tool, setTool] = useState<TreeTool>(null);
  const [compare, setCompare] = useState<CompareState | null>(null);
  const [device, setDevice] = useState<Device>("auto");
  const [selected, setSelected] = useState<string | null>(null);
  const canvas = useRef<CanvasHandle>(null);
  const [linking, setLinking] = useState(false);
  const [linkOver, setLinkOver] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [aside, setAside] = useState<Aside>(null);
  // « Comportement »: this screen, or the whole prototype.
  const [whole, setWhole] = useState(false);
  // The component to open in the view of the components, from an element of the screen.
  const [component, setComponent] = useState<string | null>(null);
  // How to work on the screen: shown until something is selected for the first time.
  const [learned, setLearned] = usePersistentState("canvas-learned", false);
  const [chatFailure, setChatFailure] = useState<{ screen: string; why: string } | null>(null);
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
  // After an import, the links to offer wait in a banner until one answers, also when the page is reopened.
  const [offering, setOffering] = usePersistentState<boolean | null>(`link-offers:${projectId}`, null);
  const [offers, setOffers] = useState<LinkIdea[] | null>(null);
  const [changes, setChanges] = useState<HistoryView>({ undo: [], redo: [] });
  // Bumped after « Annuler » : the views that keep their own copy reload it.
  const [revision, setRevision] = useState(0);
  // The list to show first in the view of the data, when one comes from a text that follows it.
  const [dataOf, setDataOf] = useState<string | null>(null);
  const [componentsTodo, setComponentsTodo] = useState(0);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  useEffect(() => {
    api.comments(projectId).then((loaded) => setComments(loaded.comments)).catch(() => undefined);
  }, [projectId]);
  // The map of the links, with those offered after an import; null: closed.
  const [ideas, setIdeas] = useState<LinkIdea[] | null>(null);

  // Counts the changes: an answer that a newer change made out of date is not shown.
  const turn = useRef(0);
  const reload = useCallback(async (): Promise<Model | null> => {
    const mine = ++turn.current;
    const [overview, loadedStructure, loadedModel] = await Promise.all([api.project(projectId), api.structure(projectId), api.prototype(projectId)]);
    if (mine !== turn.current) return null;
    setProject(overview);
    setStructure(loadedStructure);
    setModel(loadedModel);
    const current = place.current.screen;
    show({ screen: current && loadedModel.screens.some((s) => s.id === current) ? current : loadedModel.start ?? loadedModel.screens[0]?.id ?? null }, true);
    api.history(projectId).then(setChanges).catch(() => undefined);
    return loadedModel;
  }, [projectId, show]);
  const refresh = useCallback(async () => void (await reload()), [reload]);
  /** Shows a change of the screen at once: the server then sends the screen as it made it. */
  const foresee = (id: string, change: (screen: Screen) => Screen) => {
    turn.current++;
    setModel((now) => now && { ...now, screens: now.screens.map((item) => (item.id === id && item.root ? change(item) : item)) });
  };
  /** What was refused does not stay on the screen. */
  const failed = (error: unknown) => {
    toast("error", (error as Error).message);
    void reload().catch(() => undefined);
  };

  const direct = Boolean(project?.direct);
  useEffect(() => {
    // The first time a project of Figma opens, then until one answers.
    if (!direct || offering === false) return;
    let gone = false;
    api.linkIdeas(projectId).then(({ ideas: found }) => {
      if (gone) return;
      setOffers(found);
      setOffering(true);
    }).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [projectId, direct, offering, setOffering]);
  // Without a plan to build, one map is enough: the links, and what is left to fix before a test.
  const oneMap = direct && structure !== null && !["tree", "mapline", "mermaid"].includes(structure.source ?? "");
  useEffect(() => {
    // An address kept from before: the plan is now the map.
    if (oneMap && view === "tree") show({ view: "screens" }, true);
  }, [oneMap, view, show]);
  const settleOffers = useCallback(() => {
    setOffers(null);
    setOffering(false);
  }, [setOffering]);

  useEffect(() => {
    if (view === "components") return;
    api.components(projectId)
      .then((loaded) => setComponentsTodo(loaded.items.filter((item) => item.used && !item.reviewed && item.missing_states.length).length))
      .catch(() => undefined);
  }, [projectId, view, revision]);

  // A font found nowhere is replaced: said once, then kept in « Fichiers importés ».
  const [absent, setAbsent] = useState<string[]>([]);
  const told = useRef("");
  useEffect(() => {
    if (!model) return;
    let gone = false;
    void loadFonts(model).then(() => {
      if (gone) return;
      const names = missingFonts(model);
      setAbsent(names);
      const key = `protolab:v1:fonts:${projectId}`;
      try {
        told.current ||= window.localStorage.getItem(key) ?? "";
        window.localStorage.setItem(key, names.join("|"));
      } catch {
        // No storage (private window): said again at the next opening.
      }
      if (names.length && names.join("|") !== told.current) {
        toast("info", `Police absente de cet ordinateur, remplacée par une autre : ${names.join(", ")}. Déposez son fichier (.ttf, .otf, .woff2) sur la liste des écrans.`);
      }
      told.current = names.join("|");
    });
    return () => {
      gone = true;
    };
  }, [model, projectId, toast]);

  // The banner stays: it comes back when the map is closed without an answer.
  const closeIdeas = useCallback(() => setIdeas(null), []);
  const openLinks = async () => {
    try {
      await blocks.flush();
      setIdeas((await api.linkIdeas(projectId)).ideas);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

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

  /** After a deletion, or React code saved: the message says it, with « Annuler » beside. */
  const removed = useCallback(async (message: string) => {
    const last = (await api.history(projectId).catch(() => null))?.last;
    toast("info", message, last ? { label: "Annuler", run: () => void stepHistory(true, last) } : undefined);
  }, [projectId, stepHistory, toast]);

  useEffect(() => {
    reload().catch((error: Error) => toast("error", error.message));
  }, [reload, toast]);

  useEffect(() => {
    setSelected(null);
    setAside((current) => (current === "behavior" ? current : null)); // « Comportement » follows from screen to screen
    setLinking(false);
    setCompare(null);
    if (!screenId) return setHistory([]);
    api.chatHistory(projectId, screenId).then(setHistory).catch(() => setHistory([]));
  }, [projectId, screenId]);

  const screen = model?.screens.find((item) => item.id === screenId) ?? null;
  const shownWidth = screen ? inFormat(screen, device).width : 390;
  /** The element selected, as it is now on the screen. */
  const selection = useMemo(() => findNode(screen?.root, selected), [screen, selected]);
  /** What a click passes from one screen to another, told on the element itself. */
  const carried = useMemo(() => (model && screen && selection
    ? { brings: brought(model, screen, selection, currentTarget(screen, selection)), givers: giversOf(model, screen, selection) }
    : { brings: null, givers: [] }), [model, screen, selection]);
  const setSelection = useCallback((node: PNode | null) => setSelected(node?.id ?? null), []);
  const blocks = useBlocks(projectId, model, screen, refresh);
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
  };

  const acceptOffers = async () => {
    try {
      const { linked } = await api.acceptLinkIdeas(projectId, (offers ?? []).map(({ screen: from, node, target }) => ({ screen: from, node, target })));
      settleOffers();
      await reload();
      void removed(`${plural(linked, "lien ajouté", "liens ajoutés")}.`);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  const setBehavior = async (kind: string, key: string, value: Record<string, unknown> | null) => {
    if (!screenId) return;
    try {
      if (kind === "actions") {
        foresee(screenId, (item) => {
          const { [key]: _last, ...actions } = item.behaviors.actions ?? {};
          if (value) actions[key] = { target: null, entity: null, ...value } as Action;
          return { ...item, behaviors: { ...item.behaviors, actions } };
        });
      }
      const entry = await api.setBehavior(projectId, screenId, kind, key, value);
      setHistory((items) => [...items, entry]);
      await reload();
    } catch (error) {
      failed(error);
    }
  };

  /** Turns on or off what ProtoLab does by itself. */
  const setAutomatic = async (change: Parameters<typeof api.setAutomatic>[1]) => {
    try {
      await blocks.flush();
      await api.setAutomatic(projectId, change);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  /** Shows an element on its screen, once this one is there. */
  const openElement = (target: string, nodeId?: string) => {
    setIdeas(null);
    pick(target);
    if (nodeId) window.setTimeout(() => setSelected(nodeId), 80);
  };

  /** A number a rule changes (« total = quantité × prix »), created as it is written. */
  const createVariable = async (name: string) => {
    try {
      const { variables } = await api.prototypeSettings(projectId);
      await api.setVariables(projectId, [...variables.map((item) => ({ ...item })), { name, label: name, type: "number", options: [], initial: "0" }]);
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
    const node = selection.id;
    try {
      if (model?.screens.some((item) => item.id === target) || target === "back") foresee(screenId, (item) => withLink(item, node, target));
      await blocks.flush();
      const entry = await api.setLink(projectId, screenId, node, target);
      setHistory((items) => [...items, entry]);
      await reload();
    } catch (error) {
      failed(error);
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
      if (op === "hide" || op === "show") foresee(screenId, (item) => ({ ...item, root: withNode(item.root!, node, (layer) => ({ ...layer, layout_hidden: op === "hide" })) }));
      await api.changeLayout(projectId, screenId, node, op, after);
      await reload();
    } catch (error) {
      failed(error);
    }
  };
  /** A text written by hand no longer follows the data: said at once, with the way back and the way to change the data instead. */
  const warnCut = (cut: Cut | null) => {
    if (!cut) return;
    void api.history(projectId).then(({ last }) => {
      if (!last) return;
      const back = () => stepHistory(true, last);
      toast("info", cut.message, [
        { label: "Annuler", run: () => void back() },
        ...(cut.entity ? [{ label: "Modifier la donnée", run: () => void back().then(() => openData(cut.entity!)) }] : []),
      ]);
    }).catch(() => undefined);
  };
  const openData = (entity: string) => {
    setDataOf(entity);
    setView("data");
  };
  const write = async (node: string, text: string) => {
    if (!screenId || !model) return;
    const before = model;
    try {
      await blocks.flush();
      foresee(screenId, (item) => ({ ...item, root: withNode(item.root!, node, (layer) => (layer.type === "text" ? { ...layer, text, spans: undefined } : layer)) }));
      await api.changeText(projectId, screenId, node, text);
      const after = await reload();
      if (after) warnCut(cutBy(before, after, screenId, node));
    } catch (error) {
      failed(error);
    }
  };
  const keep = async (node: string, variable: string, value: string) => {
    if (!screenId) return;
    try {
      await blocks.flush();
      await api.changeKept(projectId, screenId, node, variable, value);
    } catch (error) {
      toast("error", (error as Error).message);
    }
    await reload();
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
    if (created) setAside("add");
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
      if (view !== "screens" || !selection || linking || event.ctrlKey || event.metaKey || target?.closest("input, textarea, select, button, [role=dialog], [role=alertdialog]")) return;
      if (event.key === "Delete" || event.key === "Backspace") discard();
      else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowLeft")) step(-1);
      else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowRight")) step(1);
      else if (event.key === "Escape") {
        setSelected(null);
        setAside(null);
      }
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The model can take minutes: by then, another screen may be open.
  const openScreen = useLatest(screenId);
  const send = async (message: string): Promise<boolean> => {
    if (!screenId) return false;
    const here = () => openScreen.current === screenId;
    const name = screen?.name ?? "";
    setBusy("chat");
    setChatFailure(null);
    try {
      const element = vision ? preview.current?.querySelector<HTMLElement>(".pl-root") : null;
      const image = element ? await captureElement(element) : null;
      const entry = await api.chat(projectId, screenId, message, selection?.id ?? null, image);
      if (here()) setHistory((items) => [...items, entry]);
      else toast("info", `« ${name} » : ${entry.reply}`);
      if (entry.changes.length) await reload();
      return true;
    } catch (error) {
      const why = (error as Error).message;
      if (here()) setChatFailure({ screen: screenId, why });
      else toast("error", `« ${name} » : ${why}`);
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

  const share = async () => {
    setBusy("export:draft");
    try {
      await blocks.flush();
      await downloadReview(projectId);
      toast("success", "Envoyez le fichier téléchargé. Les commentaires reçus s’ajoutent dans « Partager », Commentaires reçus.");
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const receive = async (files: File[]) => {
    setBusy("comments");
    try {
      const result = await api.importComments(projectId, files);
      setComments(result.comments);
      for (const error of result.import_errors) toast("error", `${error.file} : ${error.message}`);
      if (result.import_errors.length < files.length) toast(result.added ? "success" : "info", result.added ? `${plural(result.added, "commentaire ajouté", "commentaires ajoutés")}.` : "Ces commentaires étaient déjà là.");
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const changeComment = async (comment: ReviewComment, change: { done?: boolean; removed?: boolean }) => {
    try {
      setComments((await api.changeComment(projectId, comment, change)).comments);
      if (change.removed) toast("info", "Commentaire supprimé.", { label: "Annuler", run: () => void changeComment(comment, { removed: false }) });
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  if (!project || !structure || !model) return <main className="px-7 py-12 text-ink-muted">Chargement du projet…</main>;

  if (!model.screens.length && view !== "components") {
    return (
      <main className="mx-auto flex max-w-[760px] flex-col gap-6 px-4 py-16 sm:px-7">
        <h1 className="text-[28px] font-bold text-ink">{project.name}</h1>
        <FigmaStart projectId={projectId} onImported={refresh} />
        <h2 className="mt-2 text-[17px] font-bold text-ink">Ou partez d’un écran vide</h2>
        <FirstScreen projectId={projectId} onCreated={openFree} />
        <button type="button" className="self-start text-[13px] font-medium text-accent hover:underline" onClick={() => setView("components")}>Importer des composants</button>
      </main>
    );
  }

  // Offered, and still there: one may have linked some of them by hand meanwhile.
  const drawn = model.screens.filter((item) => item.root);
  const waiting = offers?.filter((idea) => {
    const from = drawn.find((item) => item.id === idea.screen);
    const node = findNode(from?.root, idea.node);
    return from && node && !currentTarget(from, node);
  });
  const unlinked = !waiting || offering === false ? null : waiting.length ? waiting.length : drawn.length > 1 && !drawn.some((item) => wiredTargets(item).size) ? 0 : null;
  const issues = readiness(model, project.images?.missing_count ?? 0);
  const warnings = issues.filter((issue) => issue.level === "warning").length;
  const fitting = room > 0 && shownWidth > room ? room / shownWidth : 1;

  const treeTodo = structure.source === "tree"
    ? structure.screens.filter((item) => !item.excluded && (item.kind === "figma_only" || (item.kind === "deduced" && !item.mapline?.extra_kind))).length
    : 0;
  // On the right: what was asked for, else the element selected, else what can be added.
  const panel = aside === "behavior" && view === "screens" ? "behavior"
    : !screen?.root ? null
      : selection && aside !== "add" ? "properties"
        : column || aside === "add" ? "add" : null;
  /** A click selects a whole block, not one of its layers (a double click goes inside). */
  const choose = (node: PNode | null) => {
    // The background of the screen: nothing in particular, unless it is a list.
    const ground = node && node.id === screen?.root?.id && !screen.groups?.some((item) => item.container === node.id);
    const own = node && find(blocks.list, rootOf(node.id));
    setSelected(ground ? null : own ? own.id : node?.id ?? null);
    setAside(null);
    if (node && !ground) setLearned(true);
  };
  const leadsTo = (target: string | null) => (target === "back" ? "Écran précédent" : model.screens.find((item) => item.id === target)?.name ?? null);
  const toScreens = (
    <button type="button" className="btn-ghost btn-sm -ml-2 shrink-0" onClick={() => setView("screens")}>
      <ArrowLeft className="h-4 w-4" aria-hidden />
      Écrans
    </button>
  );
  const hasFormats = model.screens.some((item) => item.alt);
  const segment = (on: boolean) => `rounded-lg px-2.5 text-[13px] font-medium ${on ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`;
  const segments = "inline-flex h-9 rounded-[10px] bg-surface-3 p-[3px]";

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col lg:h-[calc(100vh-64px)]">
    {ideas && (
      <LinkMap projectId={projectId} model={model} ideas={ideas} onClose={closeIdeas} onChanged={refresh}
        onAccepted={async () => {
          closeIdeas();
          settleOffers();
          await reload();
          onTry(null);
        }}
        tools={oneMap && (
          <>
            {llmReady && <button type="button" aria-pressed={tool === "batch"} className={`btn-sm ${tool === "batch" ? "btn-soft" : "btn-ghost"}`} title="L’IA passe sur chaque écran" onClick={() => setTool(tool === "batch" ? null : "batch")}>Tout rendre interactif</button>}
            <button type="button" aria-pressed={tool === "readiness"} className={`btn-sm ${tool === "readiness" ? "btn-soft" : "btn-ghost"}`} onClick={() => setTool(tool === "readiness" ? null : "readiness")}>
              {warnings ? <TriangleAlert className="h-4 w-4 text-warning-text" aria-hidden /> : <Check className="h-4 w-4 text-success-text" aria-hidden />}
              {warnings ? `À corriger (${warnings})` : "Prêt pour un test"}
            </button>
          </>
        )}
        panel={oneMap && tool === "readiness" ? <ReadinessPanel issues={issues} notes={[]} onOpen={openElement} onClose={() => setTool(null)} />
          : oneMap && tool === "batch" ? <BatchPanel projectId={projectId} model={model} vision={vision} llmReady={llmReady} onDone={refresh} onOpen={(id) => openElement(id)} onClose={() => setTool(null)} /> : undefined} />
    )}
    {bar && createPortal(
      <EditorActions
        project={project}
        history={changes}
        onUndo={() => void stepHistory(true)}
        onRedo={() => void stepHistory(false)}
        onTry={() => void blocks.flush().then(() => onTry(screenId))}
        onView={(next) => {
          setIdeas(null);
          setDataOf(null);
          setComponent(null);
          setView(next);
        }}
        componentsTodo={componentsTodo}
        onBehavior={() => {
          if (view !== "screens") setView("screens");
          setWhole(!screen?.root);
          setAside("behavior");
        }}
        onCompare={view !== "fidelity" && model.screens.some((item) => item.root && !item.free) ? () => void blocks.flush().then(() => setView("fidelity")) : undefined}
        wide={!column}
        onWide={view === "screens" ? () => setColumn(!column) : undefined}
        onChanged={refresh}
        onRemoved={removed}
        onExport={(what) => void exportAs(what)}
        onShare={() => void share()}
        comments={comments.filter((item) => !item.done).length}
        exporting={busy === "export:draft"}
        missingFonts={absent}
      />, bar)}
    {view === "tree" && !oneMap ? (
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
        back={toScreens}
        onOpenNode={(target, nodeId) => {
          pick(target);
          if (nodeId) {
            const root = model.screens.find((item) => item.id === target)?.root;
            window.setTimeout(() => choose(findNode(root, nodeId)), 80);
          }
        }}
        onRemoved={removed}
        onChanged={refresh}
      />
    ) : view === "components" ? (
      <Suspense fallback={<p className="p-6 text-sm text-ink-muted">Chargement…</p>}>
        <ComponentsPanel key={`components-${revision}`} back={toScreens} initial={component} projectId={projectId} model={model} llmReady={llmReady} onSettings={onSettings} onChanged={refresh} onRemoved={removed} />
      </Suspense>
    ) : view === "fidelity" ? (
      <FidelityPanel
        model={model}
        absent={absent}
        back={toScreens}
        onFiles={async (files) => {
          try {
            const { images } = await api.uploadImages(projectId, files);
            const count = images.renders - project.images.renders;
            toast(count > 0 ? "success" : "error", count > 0 ? `${plural(count, "image d’écran ajoutée", "images d’écrans ajoutées")}.` : "Aucune image ne porte le nom d’un écran.");
            await reload();
          } catch (error) {
            toast("error", (error as Error).message);
          }
        }}
        onOpen={(target, highlight, nodeId) => {
          pick(target);
          const root = model.screens.find((item) => item.id === target)?.root;
          // After the screen has changed, which closes the comparison of the previous one.
          window.setTimeout(() => {
            setCompare({ mode: highlight ? "highlight" : "overlay", opacity: 50, highlight });
            if (nodeId) choose(findNode(root, nodeId));
          }, 80);
        }}
      />
    ) : view === "comments" ? (
      <CommentsPanel model={model} comments={comments} back={toScreens} busy={busy === "comments" || busy === "export:draft"} onFiles={(files) => void receive(files)} onShare={() => void share()} onOpen={pick} onChange={(comment, change) => void changeComment(comment, change)} />
    ) : view === "data" ? (
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`mx-auto w-full px-4 pt-4 sm:px-7 ${model.entities.length > 3 ? "max-w-[1220px]" : "max-w-[980px]"}`}>{toScreens}</div>
        <DataPanel key={`data-${revision}`} focus={dataOf} project={project} model={model} llmReady={llmReady} onChanged={refresh} />
      </main>
    ) : (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      {!column ? (
        <div className="flex border-b border-line bg-surface p-1.5 lg:border-b-0 lg:border-r">
          <button type="button" className="nn-icon-btn" aria-expanded={false} aria-label="Afficher les colonnes" title="Afficher les colonnes" onClick={() => setColumn(true)}>
            <PanelLeftOpen className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : <aside className="border-b border-line bg-surface lg:w-[240px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <ScreensPanel
          project={project}
          structure={structure}
          current={screenId}
          todo={warnings || treeTodo}
          onPick={pick}
          onTree={oneMap ? undefined : () => setView("tree")}
          model={model}
          onLinks={() => void openLinks()}
          onChanged={refresh}
          onFree={openFree}
          onAdded={() => void api.linkIdeas(projectId).then(({ ideas: found }) => {
            if (!found.length) return;
            setOffers(found);
            setOffering(true);
          }).catch(() => undefined)}
          linkOver={linkOver}
          llmReady={llmReady}
        />
      </aside>}

      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <h1 className="sr-only">{screen?.name ?? "Écran"}</h1>
        {unlinked !== null && <LinkBanner count={unlinked} onSee={() => void openLinks()} onAccept={acceptOffers} onClose={settleOffers} />}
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
                const result = await compareWithReference(element, screen.reference, model);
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

        <div className="min-h-0 flex-1 overflow-x-auto bg-surface-2 p-4 sm:p-6 lg:overflow-auto"
          onClick={(event) => event.target === event.currentTarget && choose(null)}>
          <div ref={frame} className="relative flex flex-col gap-3" onClick={(event) => event.target === event.currentTarget && choose(null)}>
          {(fitting < 1 || hasFormats) && (
            <div className="flex justify-center gap-2">
              {fitting < 1 && (
                <div className={segments} role="group" aria-label="Taille de l’aperçu">
                  {([[false, "Ajuster", `Tout l’écran, à ${Math.round(fitting * 100)} %`], [true, "100 %", "Taille réelle, à faire défiler"]] as const).map(([value, label, title]) => (
                    <button key={label} type="button" aria-pressed={fullSize === value} title={title} onClick={() => setFullSize(value)} className={segment(fullSize === value)}>{label}</button>
                  ))}
                </div>
              )}
              {hasFormats && (
                <div className={segments} role="group" aria-label="Format">
                  {([["auto", "Auto"], ["mobile", "Mobile"], ["desktop", "Desktop"]] as const).map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)} className={segment(device === value)}>{label}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div ref={preview} onPointerDown={(event) => canvas.current?.onPointerDown(event)} onDoubleClick={(event) => canvas.current?.onDoubleClick(event)}
            className={"select-none relative mx-auto w-full shrink-0 overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.10),0_1px_2px_rgba(16,24,40,.06)]"} style={fullSize ? { width: shownWidth } : { maxWidth: shownWidth }}>
            <ScaledFrame width={shownWidth}>
              <ErrorBoundary resetKey={`${screenId}:${model.generated_at}`}>
              <Player
                key="edit"
                ref={player}
                model={model}
                device={device}
                initialScreen={screenId}
                mode="edit"
                asDrawn={Boolean(compare)}
                selected={selection?.id ?? null}
                onSelect={choose}
                onScreenChange={onScreenChange}
              />
              </ErrorBoundary>
            </ScaledFrame>
            {screen?.free && blocks.view && !blocks.list.length && <p className="pointer-events-none absolute inset-x-6 top-1/3 text-center text-sm text-[#475467]">Écran vide : glissez un bloc ici, ou cliquez-le.</p>}
            {screen?.root && (
              <CanvasLayer
                ref={canvas}
                preview={preview}
                screen={screen}
                blocks={blocks.list}
                free={blocks.root}
                selected={selection?.id ?? null}
                linking={linking}
                leadsTo={selection ? leadsTo(currentTarget(screen, selection)) : null}
                brings={carried.brings}
                givers={carried.givers}
                onOpen={openElement}
                onSelect={(id) => {
                  setSelected(id);
                  setAside(null);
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
          {!learned && screen?.root && <p className="text-center text-[13px] text-ink-subtle">Cliquez un élément pour le régler, glissez-le pour le déplacer, double-cliquez un texte pour l’écrire.</p>}
          </div>
        </div>
        {linking && screen && selection && (
          <LinkTray model={model} screen={screen} label={labelOf(selection)} target={currentTarget(screen, selection)} over={linkOver} onPick={(target) => void linkTo(target)} onClose={() => setLinking(false)} />
        )}
        {screen?.root && (
          <ChatDock key={screenId} history={history} selection={selection} onClearSelection={() => choose(null)} onSend={send} onUndo={undo} busy={busy === "chat"} failure={chatFailure?.screen === screenId ? chatFailure.why : null} llmReady={llmReady} onSettings={onSettings} />
        )}
      </main>

      {panel && <aside className="flex min-h-[420px] flex-col border-t border-line bg-surface lg:h-full lg:min-h-0 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0" aria-label={panel === "add" ? "Ajouter à l’écran" : panel === "properties" ? "Réglages de l’élément" : "Comportement"}>
        {panel === "behavior" && (
          <div className="flex flex-col gap-2 border-b border-line px-4 pb-3 pt-3">
            <div className="flex items-center">
              <h2 className="flex-1 text-[15px] font-bold text-ink">Comportement</h2>
              <button type="button" className="nn-icon-btn -mr-1" aria-label="Fermer" title="Fermer" onClick={() => setAside(null)}><X className="h-4 w-4" aria-hidden /></button>
            </div>
            <div className="flex h-9 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Ce qui est montré">
              {[false, true].map((value) => (
                <button key={String(value)} type="button" aria-pressed={whole === value} onClick={() => setWhole(value)} className={`flex-1 rounded-lg px-2 text-[13px] font-medium ${whole === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>{value ? "Tout le prototype" : "Cet écran"}</button>
              ))}
            </div>
          </div>
        )}
        {panel === "properties" && (
          <button type="button" className="mx-2 mt-2 inline-flex min-h-[36px] items-center gap-1.5 self-start rounded-lg px-2 text-[13px] font-medium text-accent hover:bg-surface-3" onClick={() => setAside("add")}>
            <Plus className="h-4 w-4" aria-hidden />
            Ajouter à l’écran
          </button>
        )}
        {panel === "properties" && screen && selection && (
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
            onSelect={setSelection}
            onSet={(kind, key, value) => setBehavior(kind, key, value)}
            onAutomatic={(ids, on) => setAutomatic({ screen: screen.id, ids, on })}
            onText={write}
            onEditable={setEditable}
            onStep={step}
            onDuplicate={duplicate}
            onRemove={discard}
            onResetLayout={resetLayout}
            onVariable={createVariable}
            onKept={keep}
            onOpen={openElement}
            onComponent={(key) => {
              setComponent(key);
              setView("components");
            }}
          />
        )}
        {panel === "add" && screen && (
          <Palette view={blocks.view} list={blocks.list} selected={selected ? rootOf(selected) : null}
            onAdd={addBlock}
            onDrag={(event, item, label) => canvas.current?.drag(event, item, label)}
            onSelect={(id) => {
              setSelected(id);
              setAside(null);
            }}
            onComponents={() => {
              setComponent(null);
              setView("components");
            }}
            onDescribe={llmReady ? describe : undefined}>
            {blocks.free && (
              <Fold title="Réglages de l’écran">
                <ScreenSettings screen={blocks.free} onChange={blocks.setFree} onDelete={() => setDeleting(true)} />
              </Fold>
            )}
            <LayoutChanges screen={screen} onReset={resetLayout} />
          </Palette>
        )}
        {panel === "add" && aside === "add" && block && blocks.view && (
          <section aria-label="Réglages du bloc ajouté" className="flex max-h-[50%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-line p-4">
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">{KIND_LABEL[block.kind]}</h2>
              <button type="button" className="min-h-[28px] text-[13px] font-medium text-accent hover:underline" onClick={() => setAside(null)}>Tous ses réglages</button>
            </div>
            <BlockLook block={block} view={blocks.view} onChange={(update, now) => blocks.set(patch(blocks.list, block.id, update), now ?? false)} />
          </section>
        )}
        {panel === "behavior" && whole && (
          <div className="flex flex-col gap-4 overflow-y-auto p-4">
            <AutomaticFamilies model={model} onFamily={(family, on) => setAutomatic({ family, on })} onElement={(target, node) => { setAside(null); openElement(target, node); }} />
            <div className="border-t border-line pt-3"><PrototypeSettings projectId={projectId} onChanged={refresh} /></div>
          </div>
        )}
        {panel === "behavior" && !whole && (
          <InteractionsPanel
            model={model}
            onOpen={openElement}
            screen={screen}
            names={names}
            profiles={new Map((model.profiles ?? []).map((item) => [item.id, item.name]))}
            selected={selection?.id ?? null}
            onSelect={setSelected}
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
