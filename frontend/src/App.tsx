import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FolderOpen, Settings } from "lucide-react";
import logoApp from "./assets/protolab.svg";
import { EditorPage } from "./components/EditorPage";
import { LibrariesPage } from "./components/LibrariesPage";
import { ProjectsPage } from "./components/ProjectsPage";
import { SettingsPage } from "./components/SettingsPage";
import { ThemeToggle } from "./components/ThemeToggle";
import { ToastProvider, useToast } from "./components/Toasts";
import { api } from "./lib/api";
import type { Health, Page, ProjectOverview } from "./lib/types";
import { usePersistentState } from "./lib/usePersistentState";
import { TestShell } from "./player/TestShell";
import type { Model } from "./player/types";

export default function App() {
  return (
    <ToastProvider>
      <Workspace />
    </ToastProvider>
  );
}

const PAGES: Page[] = ["projects", "editor", "libraries", "settings"];

function Workspace() {
  const toast = useToast();
  const [storedPage, setPage] = usePersistentState<Page>("page", "projects");
  // Pages of 0.1.0 (Sources, Structure, Prototype) are now the editor.
  const page: Page = PAGES.includes(storedPage) ? storedPage : "editor";
  const [projectId, setProjectId] = usePersistentState<string | null>("project", null);
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [settingsDismissed, setSettingsDismissed] = usePersistentState("settingsDismissed", false);
  const [test, setTest] = useState<Model | null>(null);

  const [deepLink] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return { project: params.get("projet"), libraries: params.get("page") === "libraries" };
  });
  const refreshHealth = useCallback(() => api.health().then(setHealth), []);

  // Opened by the Figma plugin after an import: /?projet=<id> shows that project, /?page=libraries the design system.
  useEffect(() => {
    if (!deepLink.project && !deepLink.libraries) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (deepLink.project) {
      setProjectId(deepLink.project);
      setPage("editor");
    } else {
      setPage("libraries");
    }
  }, []);

  useEffect(() => {
    api.health()
      .then((loaded) => {
        setHealth(loaded);
        if (!loaded.configured && !settingsDismissed && !deepLink.project && !deepLink.libraries) setPage("settings");
      })
      .catch(() => setHealthError(true));
    // Only on startup.
  }, []);

  useEffect(() => {
    if (!projectId) {
      setProject(null);
      if (page === "editor") setPage("projects");
      return;
    }
    api.project(projectId)
      .then(setProject)
      .catch(() => {
        setProjectId(null);
        setPage("projects");
      });
  }, [projectId]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [page]);

  const openTest = async (versionId: string | null) => {
    if (!projectId) return;
    try {
      setTest(versionId ? await api.version(projectId, versionId) : await api.prototype(projectId));
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  if (test) return <TestShell model={test} onExit={() => setTest(null)} />;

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
            {project ? project.name : "Projets"}
          </button>
          {project && (
            <button type="button" onClick={() => setPage("editor")} aria-current={page === "editor" ? "page" : undefined} className={`nn-appbar-tab ${page === "editor" ? "is-active" : ""}`}>
              Éditeur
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
              title={llmReady ? `Modèle : ${health.model}` : "Configurer la connexion"}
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

      {(healthError || (health && !llmReady)) && page !== "settings" && (
        <div className="border-b border-warning-line bg-warning-soft">
          <p className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-warning-text sm:px-7">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            {healthError
              ? "Le serveur Python est injoignable. Vérifiez qu’il est bien démarré."
              : "Sans connexion au modèle IA, le chat est indisponible : les écrans, les liens Figma, les données importées et les tests fonctionnent."}
            {!healthError && (
              <button type="button" className="ml-1 font-medium underline" onClick={() => setPage("settings")}>
                Configurer
              </button>
            )}
          </p>
        </div>
      )}

      {page === "projects" && (
        <ProjectsPage
          currentId={projectId}
          onOpen={(id) => {
            setProjectId(id);
            setPage("editor");
          }}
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
          onLater={() => {
            setSettingsDismissed(true);
            setPage(projectId ? "editor" : "projects");
          }}
        />
      )}
      {page === "editor" && project && projectId && (
        <EditorPage key={projectId} projectId={projectId} llmReady={llmReady} vision={Boolean(health?.vision)} onTest={openTest} onSettings={() => setPage("settings")} onLibraries={() => setPage("libraries")} />
      )}
    </div>
  );
}
