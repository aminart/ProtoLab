import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FolderOpen, Settings } from "lucide-react";
import logoApp from "./assets/protolab.svg";
import { EditorPage } from "./components/EditorPage";
import { LibrariesPage } from "./components/LibrariesPage";
import { ProjectsPage } from "./components/ProjectsPage";
import { ParticipantPage } from "./components/tests/ParticipantPage";
import { SettingsPage } from "./components/SettingsPage";
import { TestsPage } from "./components/TestsPage";
import { ThemeToggle } from "./components/ThemeToggle";
import { ToastProvider, useToast } from "./components/Toasts";
import { api } from "./lib/api";
import type { Health, Page, ProjectOverview } from "./lib/types";
import { leave, navigate, parseRoute, useRoute, type Route } from "./lib/route";
import { usePersistentState } from "./lib/usePersistentState";
import { TestShell } from "./player/TestShell";
import type { Model } from "./player/types";

/** Window of a participant: /?seance=<project>.<session>, the prototype alone, without the app around it. */
const PARTICIPANT = /^([a-z0-9_-]{1,64})\.([a-z0-9_-]{1,64})$/.exec(new URLSearchParams(window.location.search).get("seance") ?? "");

export default function App() {
  return (
    <ToastProvider>
      {PARTICIPANT ? <ParticipantPage projectId={PARTICIPANT[1]} sessionId={PARTICIPANT[2]} /> : <Workspace />}
    </ToastProvider>
  );
}

const PAGES: Page[] = ["projects", "editor", "tests", "libraries", "settings"];
const TITLES: Record<Page, string> = { projects: "Projets", editor: "Prototype", tests: "Tests", libraries: "Design system", settings: "Paramètres" };

/** Where to open without an address: what the plugin asks (/?projet=<id>, /?page=libraries), else where one was. */
function firstRoute(): Route {
  const params = new URLSearchParams(window.location.search);
  const read = <T,>(key: string): T | null => {
    try {
      return JSON.parse(window.localStorage.getItem(`protolab:v1:${key}`) ?? "null") as T | null;
    } catch {
      return null;
    }
  };
  const asked = params.get("projet");
  if (asked) return { page: "editor", project: asked };
  if (params.get("page") === "libraries") return { page: "libraries" };
  const page = read<Page>("page");
  const project = read<string>("project");
  // Pages of 0.1.0 (Sources, Structure, Prototype) are now the editor.
  return { page: page ? (PAGES.includes(page) ? page : "editor") : "projects", project };
}

function Workspace() {
  const toast = useToast();
  const [asked] = useState(() => {
    const direct = new URLSearchParams(window.location.search);
    const fromPlugin = direct.has("projet") || direct.has("page");
    if (fromPlugin || !parseRoute(window.location.hash)) navigate(firstRoute(), true);
    return fromPlugin;
  });
  const route = useRoute() ?? { page: "projects" as const };
  const playing = route.page === "play";
  const page: Page = route.page === "play" ? "editor" : route.page;
  const [, storePage] = usePersistentState<Page>("page", "projects");
  // The last project opened: its tabs stay while one looks at the settings or the design system.
  const [lastProject, setProjectId] = usePersistentState<string | null>("project", null);
  const projectId = route.project ?? lastProject;
  const setPage = useCallback((next: Page, id: string | null = projectId) => navigate({ page: next, project: id }), [projectId]);
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [settingsDismissed, setSettingsDismissed] = usePersistentState("settingsDismissed", false);
  const [test, setTest] = useState<Model | null>(null);

  const refreshHealth = useCallback(() => api.health().then(setHealth), []);

  useEffect(() => storePage(page), [page, storePage]);
  useEffect(() => {
    if (route.project) setProjectId(route.project);
  }, [route.project, setProjectId]);
  useEffect(() => {
    document.title = [TITLES[page], page === "editor" || page === "tests" ? project?.name : null, "ProtoLab"].filter(Boolean).join(" · ");
  }, [page, project?.name]);

  useEffect(() => {
    api.health()
      .then((loaded) => {
        setHealth(loaded);
        // The very first time only: then the light in the bar is enough.
        if (!loaded.configured && !settingsDismissed && !asked) {
          setSettingsDismissed(true);
          setPage("settings");
        }
      })
      .catch(() => setHealthError(true));
    // Only on startup.
  }, []);

  useEffect(() => {
    if (!projectId) {
      setProject(null);
      return;
    }
    setProject((current) => (current?.id === projectId ? current : null));
    api.project(projectId)
      .then(setProject)
      .catch(() => {
        setProjectId(null);
        if (parseRoute(window.location.hash)?.project === projectId) navigate({ page: "projects" }, true);
      });
    // Read again when one leaves the list, where its name may have changed.
  }, [projectId, page === "projects"]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [page]);

  const played = playing ? route.version ?? "" : null;
  useEffect(() => {
    setTest(null);
    if (played === null || !projectId) return;
    let cancelled = false;
    (played ? api.version(projectId, played) : api.prototype(projectId))
      .then((loaded) => !cancelled && setTest(loaded))
      .catch((error: Error) => {
        if (cancelled) return;
        toast("error", error.message);
        leave({ page: "editor", project: projectId });
      });
    return () => {
      cancelled = true;
    };
  }, [played, projectId, toast]);

  if (playing) {
    if (!test) return <main className="px-7 py-12 text-ink-muted">Chargement du prototype…</main>;
    return <TestShell model={test} onExit={() => leave({ page: "editor", project: projectId })} />;
  }

  const llmReady = Boolean(health?.configured);

  return (
    <div className="min-h-screen">
      <header className="nn-appbar z-40 lg:sticky lg:top-0">
        <a
          href="#"
          className="nn-appbar-brand"
          onClick={(event) => {
            event.preventDefault();
            setPage(projectId ? "editor" : "projects");
          }}
        >
          <img className="nn-appbar-icon" src={logoApp} alt="" />
          ProtoLab
        </a>
        <nav aria-label="Navigation principale" className="nn-appbar-nav">
          <button type="button" onClick={() => setPage("projects")} aria-current={page === "projects" ? "page" : undefined} className={`nn-appbar-tab gap-2 ${page === "projects" ? "is-active" : ""}`}>
            <FolderOpen className="h-4 w-4" aria-hidden />
            Projets
          </button>
          {project && <span className="ml-1 hidden max-w-[220px] self-center truncate border-l border-line-strong pl-4 pr-1 text-sm font-bold text-ink md:block" title={project.name}>{project.name}</span>}
          {project && (
            <button type="button" onClick={() => setPage("editor")} aria-current={page === "editor" ? "page" : undefined} className={`nn-appbar-tab ${page === "editor" ? "is-active" : ""}`}>
              Prototype
            </button>
          )}
          {project && (
            <button type="button" onClick={() => setPage("tests")} aria-current={page === "tests" ? "page" : undefined} className={`nn-appbar-tab ${page === "tests" ? "is-active" : ""}`}>
              Tests
            </button>
          )}
          <button type="button" onClick={() => setPage("libraries")} aria-current={page === "libraries" ? "page" : undefined} className={`nn-appbar-tab ${page === "libraries" ? "is-active" : ""}`}>
            Design system
          </button>
        </nav>
        <div className="nn-appbar-tools">
          {health && (
            <button
              type="button"
              onClick={() => setPage("settings")}
              aria-label={`${llmReady ? "Modèle IA connecté" : "IA non configurée"} : paramètres de connexion`}
              title={llmReady ? `Modèle : ${health.model}` : "Sans connexion au modèle IA, le chat et la génération sont indisponibles ; le reste fonctionne. Cliquez pour la configurer."}
              className={`flex min-h-[32px] items-center gap-2 rounded-full px-3 text-[13px] font-medium transition hover:opacity-90 ${
                llmReady ? "bg-success-soft text-success-text" : "bg-warning-soft text-warning-text"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${llmReady ? "bg-success" : "bg-warning"}`} />
              <span className="hidden sm:inline">{llmReady ? "Modèle IA connecté" : "IA non configurée"}</span>
            </button>
          )}
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setPage("settings")}
            aria-label="Paramètres"
            aria-current={page === "settings" ? "page" : undefined}
            title="Paramètres"
            className={`nn-icon-btn ${page === "settings" ? "bg-accent-soft text-accent-ink" : ""}`}
          >
            <Settings className="h-[19px] w-[19px]" aria-hidden />
          </button>
        </div>
      </header>

      {healthError && (
        <div className="border-b border-warning-line bg-warning-soft">
          <p className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-warning-text sm:px-7">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            Le serveur Python est injoignable. Vérifiez qu’il est bien démarré.
          </p>
        </div>
      )}

      {page === "projects" && (
        <ProjectsPage
          currentId={projectId}
          onOpen={(id) => setPage("editor", id)}
          onDeleted={(id) => id === projectId && setProjectId(null)}
        />
      )}
      {page === "libraries" && <LibrariesPage />}
      {page === "settings" && (
        <SettingsPage
          onSaved={(_settings, firstSetup) => {
            refreshHealth().catch(() => setHealthError(true));
            if (firstSetup) {
              toast("success", "Connexion configurée : la génération est activée.");
              setPage(projectId ? "editor" : "projects");
            }
          }}
          onLater={() => setPage(projectId ? "editor" : "projects")}
        />
      )}
      {page === "tests" && project && projectId && <TestsPage key={projectId} projectId={projectId} onTest={(version) => navigate({ page: "play", project: projectId, version })} />}
      {page === "editor" && project && projectId && (
        <EditorPage key={projectId} projectId={projectId} llmReady={llmReady} vision={Boolean(health?.vision)} onTest={(version) => navigate({ page: "play", project: projectId, version })} onSettings={() => setPage("settings")} />
      )}
    </div>
  );
}
