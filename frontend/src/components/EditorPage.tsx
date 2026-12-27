import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Component, Layers, LayoutTemplate, ListChecks, Maximize2, MessageSquare, MousePointerClick, PanelLeftOpen, Pencil, Play, RotateCcw, X } from "lucide-react";
import { Player, ScaledFrame, inFormat, type PlayerHandle } from "../player/Player";
import type { Device, Model, PNode } from "../player/types";
import { api, downloadExport } from "../lib/api";
import { captureElement, compareWithReference } from "../lib/capture";
import { SCENARIOS } from "../player/TestShell";
import type { Scenario } from "../player/types";
import { ComparePanel, type CompareState } from "./editor/ComparePanel";
import type { ChatEntry, HistoryView, ProjectOverview, Structure } from "../lib/types";
import { ChatPanel } from "./editor/ChatPanel";
import { findNode } from "./editor/describe";
import { ScreensPanel } from "./editor/ScreensPanel";
import { LeadsTo } from "./editor/LeadsTo";
import { PropertiesPanel } from "./editor/PropertiesPanel";
import { readiness } from "./editor/readiness";
import { InteractionsPanel } from "./editor/SidePanels";
import { useToast } from "./Toasts";
import { ErrorBoundary } from "./ErrorBoundary";
import { TreePanel, type TreeTool } from "./editor/TreePanel";
import { ViewsBar, type ViewInfo } from "./editor/ViewsBar";
import { ComposePanel } from "./editor/ComposePanel";
import { NewFreeScreen } from "./editor/NewFreeScreen";
import { DataPanel } from "./editor/DataPanel";
import { navigate, parseRoute, useRoute, type ViewId } from "../lib/route";
import { usePersistentState } from "../lib/usePersistentState";
import { FileDrop } from "./ui";

// Loaded when opened: it brings the compiler of React components.
const ComponentsPanel = lazy(() => import("./editor/ComponentsPanel").then((module) => ({ default: module.ComponentsPanel })));

type Tab = "properties" | "chat" | "interactions";

/**
 * L'éditeur : les écrans à gauche, l'aperçu fidèle au centre (Éditer : un clic sélectionne ;
 * Essayer : le prototype fonctionne), et à droite le chat et la liste des interactions. Les tests avec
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
  const [mode, setMode] = useState<"compose" | "edit" | "test">("edit");
  const [tool, setTool] = useState<TreeTool>(null);
  const [compare, setCompare] = useState<CompareState | null>(null);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [device, setDevice] = useState<Device>("auto");
  const [testVars, setTestVars] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<string | null>(null);
  const [selection, setSelection] = useState<PNode | null>(null);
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
    setSelection(null);
    setCompare(null);
    if (!screenId) return setHistory([]);
    api.chatHistory(projectId, screenId).then(setHistory).catch(() => setHistory([]));
  }, [projectId, screenId]);

  const screen = model?.screens.find((item) => item.id === screenId) ?? null;
  const shownWidth = screen ? inFormat(screen, device).width : 390;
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
    setMode((current) => (current === "compose" && model && !model.screens.find((item) => item.id === screenId)?.free ? "edit" : current));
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
  }, [loaded, view, mode === "compose", Boolean(screen?.free)]);

  const openFree = async (id: string) => {
    await reload();
    show({ view: "screens", screen: id });
    setMode("compose");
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
      const entry = await api.setLink(projectId, screenId, selection.id, target);
      setHistory((items) => [...items, entry]);
      await reload();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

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

  const exportHtml = async () => {
    setBusy("export:draft");
    try {
      await downloadExport(projectId);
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
          <p className="text-sm leading-normal text-ink-muted">Composez un écran à la taille de votre choix, avec des blocs simples, votre bibliothèque ou vos composants React.</p>
          <div className="flex flex-wrap items-start gap-3">
            <NewFreeScreen projectId={projectId} onCreated={openFree} />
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
  const composing = mode === "compose" && Boolean(screen?.free);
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
  const panel = !composing && (tab !== "properties" || (editing && Boolean(selection)));
  const closePanel = () => {
    setTab("properties");
    setSelection(null);
  };

  const toolbar = (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
          <h1 className="min-w-0 flex-[1_1_160px] truncate text-base font-bold text-ink">{screen?.name ?? "Écran"}</h1>
          <div className="inline-flex h-10 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Mode">
            {([...(screen?.free ? (["compose"] as const) : []), "edit", "test"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={(screen?.free || mode !== "compose" ? mode : "edit") === value}
                onClick={() => {
                  setMode(value);
                  setSelection(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium ${mode === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}
              >
                {value === "compose" ? <LayoutTemplate className="h-4 w-4" aria-hidden /> : value === "edit" ? <Pencil className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
                {value === "compose" ? "Composer" : value === "edit" ? (screen?.free ? "Relier" : "Éditer") : "Essayer"}
              </button>
            ))}
          </div>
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
          {!composing && fitting < 1 && (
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
          {!composing && ([["chat", "Chat", MessageSquare], ["interactions", "Interactions de l’écran", ListChecks]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" className={`${value === "chat" ? "btn-ghost btn-sm" : "nn-icon-btn"} ${panel && tab === value ? "bg-accent-soft text-accent-ink" : ""}`} aria-pressed={panel && tab === value} title={value === "chat" ? undefined : label} aria-label={label}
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
      onExport={() => void exportHtml()}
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
            window.setTimeout(() => setSelection(findNode(root, nodeId)), 80);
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
          onDropLink={(target) => void setLink(target)}
        />
      </aside>}

      {composing && screen?.free ? (
        <div className="flex min-w-0 flex-1 flex-col">
          {toolbar}
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <ComposePanel key={`${screen.free}-${revision}`} projectId={projectId} freeId={screen.free} model={model} onChanged={reload} onReact={() => setView("components")}
              onDeleted={() => {
                setMode("edit");
                void reload();
              }} />
          </div>
        </div>
      ) : (<>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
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
          <div ref={preview} className="relative mx-auto w-full shrink-0 overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.10),0_1px_2px_rgba(16,24,40,.06)]" style={fullSize ? { width: shownWidth } : { maxWidth: shownWidth }}>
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
                onSelect={(node) => {
                  setSelection(node);
                  if (node && tab !== "chat") setTab("properties");
                }}
                onScreenChange={onScreenChange}
              />
              </ErrorBoundary>
            </ScaledFrame>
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
              ? "Cliquez un élément pour le régler, ou glissez-le sur un écran de la liste pour l’y relier. Un clic sur le fond désélectionne."
              : "Le prototype fonctionne comme pour un participant : saisissez, cliquez, naviguez."}
          </p>
          </div>
        </div>
      </main>

      {panel && <aside className="flex min-h-[520px] flex-col border-t border-line bg-surface lg:h-full lg:w-[380px] lg:shrink-0 lg:border-l lg:border-t-0" aria-label="Propriétés, chat et interactions">
        <div className="flex items-center gap-1 border-b border-line px-3">
          <div className="flex items-center gap-1" role="tablist" aria-label="Panneau">
          {(
            [
              ...(selection && editing ? [["properties", "Propriétés"] as const] : []),
              ["chat", "Chat"] as const,
              ["interactions", "Interactions"] as const,
            ]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`border-b-2 px-3 py-3 text-sm font-medium ${tab === value ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
          </div>
          <button type="button" className="nn-icon-btn ml-auto" aria-label="Fermer le panneau" title="Fermer" onClick={closePanel}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {tab === "properties" && screen && (
          <PropertiesPanel
            model={model}
            screen={screen}
            node={selection}
            onSelect={(node) => {
              setMode("edit");
              setSelection(node);
            }}
            onSet={(kind, key, value) => setBehavior(kind, key, value)}
            onLayout={async (node, op) => {
              if (!screenId) return;
              try {
                await api.changeLayout(projectId, screenId, node, op);
                await reload();
              } catch (error) {
                toast("error", (error as Error).message);
              }
            }}
            onResetLayout={async () => {
              if (!screenId) return;
              await api.resetLayout(projectId, screenId);
              await reload();
            }}
          />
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
      </>)}
    </div>
    )}
    </div>
  );
}
