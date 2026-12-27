import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Atom, Component, Download, Layers, LayoutTemplate, Maximize2, MousePointerClick, Pencil, Play, RotateCcw } from "lucide-react";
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
import type { Step } from "./editor/GettingStarted";
import { OverviewPanel, type OverviewTool } from "./editor/OverviewPanel";
import { InteractionsPanel } from "./editor/SidePanels";
import { useToast } from "./Toasts";
import { ErrorBoundary } from "./ErrorBoundary";
import { TreePanel } from "./editor/TreePanel";
import { StepsBar, type StepId, type StepInfo } from "./editor/StepsBar";
import { ComposePanel } from "./editor/ComposePanel";
import { NewFreeScreen } from "./editor/NewFreeScreen";
import { ComponentsPanel } from "./editor/ComponentsPanel";
import { DataPanel } from "./editor/DataPanel";
import { usePersistentState } from "../lib/usePersistentState";
import { BusyButton, FileDrop } from "./ui";

// Loaded when opened: it brings React for the isolated frames.
const ReactPanel = lazy(() => import("./editor/ReactPanel").then((module) => ({ default: module.ReactPanel })));

type Tab = "properties" | "chat" | "interactions";

/**
 * L'éditeur : les écrans à gauche, l'aperçu fidèle au centre (Éditer : un clic sélectionne ;
 * Essayer : le prototype fonctionne), et à droite le chat et la liste des interactions. Les tests avec
 * des participants, et les versions figées, sont dans l'onglet Tests.
 */
function wiredCount(screen: Model["screens"][number]): number {
  let count = 0;
  const visit = (node: PNode | null | undefined) => {
    if (!node) return;
    if (node.nav) count++;
    node.children?.forEach(visit);
  };
  visit(screen.root);
  return count;
}

export function EditorPage({ projectId, llmReady, vision, onTest, onSettings, onLibraries, onUserTests }: {
  projectId: string;
  llmReady: boolean;
  /** The model reads images: the chat sends a capture of the screen. */
  vision: boolean;
  onTest: (versionId: string | null) => void;
  onSettings: () => void;
  onLibraries: () => void;
  /** Opens the « Tests » tab: versions, tasks and sessions live there. */
  onUserTests: () => void;
}) {
  const toast = useToast();
  const player = useRef<PlayerHandle>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [structure, setStructure] = useState<Structure | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [screenId, setScreenId] = useState<string | null>(null);
  const [mode, setMode] = useState<"compose" | "edit" | "test">("edit");
  const [overview, setOverview] = useState(false);
  const [tool, setTool] = useState<OverviewTool>(null);
  const [compare, setCompare] = useState<CompareState | null>(null);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [device, setDevice] = useState<Device>("auto");
  const [testVars, setTestVars] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<string | null>(null);
  const [selection, setSelection] = useState<PNode | null>(null);
  const [tab, setTab] = useState<Tab>("properties");
  const [history, setHistory] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = usePersistentState<"tree" | "components" | "react" | "screens" | "data">(`view:${projectId}`, "tree");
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
          setView("screens");
          setMode("test");
        }
      } catch {
        // No storage (private window): open as usual.
      }
    }
    setStructure(loadedStructure);
    setModel(loadedModel);
    setScreenId((current) => (current && loadedModel.screens.some((s) => s.id === current) ? current : loadedModel.start ?? loadedModel.screens[0]?.id ?? null));
    api.history(projectId).then(setChanges).catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    if (view === "components") return;
    api.components(projectId)
      .then((loaded) => setComponentsTodo(loaded.items.filter((item) => item.used && !item.reviewed && item.missing_states.length).length))
      .catch(() => undefined);
  }, [projectId, view, revision]);

  const stepHistory = useCallback(async (backwards: boolean) => {
    try {
      const result = backwards ? await api.undoChange(projectId) : await api.redoChange(projectId);
      toast("info", `${backwards ? "Annulé" : "Rétabli"} : ${result.label}`);
      await reload();
      setRevision((value) => value + 1);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  }, [projectId, reload, toast]);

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

  const onScreenChange = useCallback((id: string) => setScreenId(id), []);
  const pick = (id: string) => {
    setView("screens");
    setOverview(false);
    setScreenId(id);
    setMode((current) => (current === "compose" && !model?.screens.find((item) => item.id === id)?.free ? "edit" : current));
    player.current?.goTo(id);
  };

  const openFree = async (id: string) => {
    await reload();
    setView("screens");
    setOverview(false);
    setScreenId(id);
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

  if (!model.screens.length && view !== "components" && view !== "react") {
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
            <NewFreeScreen projectId={projectId} onCreated={openFree} prominent />
            <button type="button" className="btn-secondary" onClick={() => setView("react")}>
              <Atom className="h-4 w-4" aria-hidden />
              Importer des composants React
            </button>
            <button type="button" className="btn-secondary" onClick={() => setView("components")}>
              <Component className="h-4 w-4" aria-hidden />
              Régler les composants de la bibliothèque
            </button>
          </div>
        </div>
      </main>
    );
  }

  const editing = mode !== "test";
  const composing = mode === "compose" && Boolean(screen?.free) && !overview;
  const interactive = model.screens.filter((item) => item.root).every((item) => Object.values(item.behaviors).some((value) => value && Object.keys(value).length) || wiredCount(item) > 0);
  const warnings = readiness(model, project.images?.missing_count ?? 0).filter((issue) => issue.level === "warning").length;
  const openTool = (value: OverviewTool) => {
    setOverview(true);
    setTool(value);
  };
  const startSteps: Step[] = [
    { id: "figma", title: "Importer les maquettes", hint: "Les exports Figma de vos écrans.", done: model.screens.some((item) => item.root) },
    { id: "mapline", title: "Importer l’arborescence Mapline", hint: "Elle liste les écrans prévus et signale ceux qui manquent.", done: Boolean(project.mapline), optional: true },
    { id: "data", title: "Ajouter des données fictives", hint: "Un tableau .csv, ou demandez au chat : « génère 15 demandes ».", done: model.entities.length > 0, optional: true },
    { id: "interactive", title: "Rendre les écrans interactifs", hint: "Le modèle passe sur chaque écran ; vous ajustez ensuite dans Propriétés.", done: interactive, action: { label: "Tout rendre interactif", run: () => openTool("batch") } },
    { id: "ready", title: "Vérifier « Prêt pour un test ? »", hint: "Écrans inatteignables, boutons sans effet.", done: interactive && warnings === 0, action: { label: "Vérifier", run: () => openTool("readiness") } },
    { id: "version", title: "Préparer un test", hint: "L’onglet Tests fige une version et enregistre les séances.", done: project.versions.length > 0, action: { label: "Ouvrir Tests", run: onUserTests } },
  ];

  const treeTodo = structure.source === "tree"
    ? structure.screens.filter((item) => !item.excluded && (item.kind === "figma_only" || (item.kind === "deduced" && !item.mapline?.extra_kind))).length
    : 0;
  const steps: StepInfo[] = project.direct ? [
    { id: "import", label: "Importer", done: model.screens.some((item) => item.root), todo: 0 },
    { id: "data", label: "Données", done: model.entities.length > 0, todo: 0 },
    { id: "interactions", label: "Ajuster", done: interactive, todo: warnings },
  ] : [
    { id: "import", label: "Importer", done: model.screens.some((item) => item.root), todo: 0 },
    { id: "tree", label: "Arbre", done: structure.source === "tree", todo: treeTodo },
    { id: "components", label: "Composants", done: componentsTodo === 0, todo: componentsTodo },
    { id: "react", label: "React", done: Boolean(model.react), todo: 0 },
    { id: "interactions", label: "Interactions", done: interactive, todo: warnings },
  ];
  const currentStep: StepId = view === "tree" ? "tree" : view === "components" ? "components" : view === "react" ? "react" : view === "data" ? "data" : "interactions";
  const goStep = (step: StepId) => {
    if (step === "tree" || step === "components" || step === "react" || step === "data") return setView(step);
    setView("screens");
    setMode("edit");
    setSelection(null);
    if (step === "import") setOverview(false);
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
          <BusyButton className="btn-secondary btn-sm" busy={busy === "export:draft"} onClick={() => exportHtml()}>
            <Download className="h-4 w-4" aria-hidden />
            Exporter
          </BusyButton>
        </div>
  );

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col lg:h-[calc(100vh-64px)]">
    <StepsBar
      projectId={projectId}
      steps={steps}
      current={currentStep}
      onStep={goStep}
      onTodo={(step) => (step === "interactions" ? (setView("screens"), openTool("readiness")) : goStep(step))}
      history={changes}
      onUndo={() => void stepHistory(true)}
      onRedo={() => void stepHistory(false)}
      onChanged={reload}
    />
    {view === "tree" ? (
      <TreePanel key={`tree-${revision}`} projectId={projectId} model={model} structure={structure} onOpen={pick} onChanged={reload} />
    ) : view === "components" ? (
      <ComponentsPanel key={`components-${revision}`} projectId={projectId} model={model} onChanged={reload} />
    ) : view === "react" ? (
      <Suspense fallback={<p className="p-6 text-sm text-ink-muted">Chargement…</p>}>
        <ReactPanel key={`react-${revision}`} projectId={projectId} model={model} onChanged={reload} />
      </Suspense>
    ) : view === "data" ? (
      <main className="min-h-0 flex-1 overflow-y-auto">
        <DataPanel key={`data-${revision}`} project={project} model={model} llmReady={llmReady} onChanged={reload} />
      </main>
    ) : (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <aside className="border-b border-line bg-surface lg:w-[260px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <ScreensPanel
          project={project}
          structure={structure}
          current={screenId}
          overview={overview}
          onOverview={() => {
            setOverview(true);
            setSelection(null);
          }}
          onPick={pick}
          onChanged={reload}
          onLibraries={onLibraries}
          onFree={openFree}
          onDropLink={(target) => void setLink(target)}
          steps={startSteps}
        />
      </aside>

      {overview && <OverviewPanel
          projectId={projectId}
          model={model}
          structure={structure}
          llmReady={llmReady}
          vision={vision}
          missingImages={project.images?.missing_count ?? 0}
          tool={tool}
          onTool={setTool}
          onOpen={pick}
          onOpenNode={(screenId, nodeId) => {
            pick(screenId);
            setMode("edit");
            if (nodeId) {
              const target = model.screens.find((item) => item.id === screenId);
              window.setTimeout(() => setSelection(findNode(target?.root, nodeId)), 80);
              setTab("properties");
            }
          }}
          onChanged={reload}
        />}

      {composing && screen?.free ? (
        <div className="flex min-w-0 flex-1 flex-col">
          {toolbar}
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <ComposePanel key={`${screen.free}-${revision}`} projectId={projectId} freeId={screen.free} model={model} onChanged={reload} onReact={() => setView("react")}
              onDeleted={() => {
                setMode("edit");
                void reload();
              }} />
          </div>
        </div>
      ) : (<>
      <main className={`min-w-0 flex-1 flex-col lg:overflow-y-auto ${overview ? "hidden" : "flex"}`}>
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

        <div className="flex flex-1 flex-col gap-2 bg-surface-2 p-4 sm:p-6">
          <div ref={preview} className="relative mx-auto w-full overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.10),0_1px_2px_rgba(16,24,40,.06)]" style={{ maxWidth: shownWidth }}>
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
      </main>

      <aside className="flex min-h-[520px] flex-col border-t border-line bg-surface lg:h-full lg:w-[380px] lg:shrink-0 lg:border-l lg:border-t-0" aria-label="Propriétés, chat et interactions">
        <div className="flex gap-1 border-b border-line px-3" role="tablist">
          {(
            [
              ["properties", "Propriétés"],
              ["chat", "Chat"],
              ["interactions", "Interactions"],
            ] as const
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
            onLink={setLink}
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
      </aside>
      </>)}
    </div>
    )}
    </div>
  );
}
