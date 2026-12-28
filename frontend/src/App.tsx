import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, FolderOpen, Moon, Palette, Settings, Sun } from "lucide-react";
import logoApp from "./assets/protolab.svg";
import { EditorPage } from "./components/EditorPage";
import { LibrariesPage } from "./components/LibrariesPage";
import { ProjectsPage } from "./components/ProjectsPage";
import { ParticipantPage } from "./components/tests/ParticipantPage";
import { SettingsPage } from "./components/SettingsPage";
import { TestsPage } from "./components/TestsPage";
import { useTheme } from "./components/useTheme";
import { Menu, MenuEntry, MenuLine } from "./components/ui";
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
  // « Essayer » starts on the screen one was editing.
  const [tryFrom, setTryFrom] = useState<string | null>(null);
  // Where the editor puts its buttons: one bar for the whole app.
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const { theme, toggleTheme } = useTheme();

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
        // The very first time only: then the line under the screen is enough.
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
    return <TestShell model={test} start={played ? null : tryFrom} onExit={() => leave({ page: "editor", project: projectId })} />;
  }

  const llmReady = Boolean(health?.configured);
  const inProject = project && page !== "projects";

  return (
    <div className="min-h-screen">
      <header className="z-40 flex flex-wrap items-center gap-x-4 border-b border-line bg-surface px-4 sm:px-5 lg:sticky lg:top-0">
        <div className="flex min-h-[60px] min-w-0 flex-1 items-center gap-1.5">
          <a
            href="#"
            className="shrink-0 rounded-lg"
            aria-label="ProtoLab, tous les projets"
            title="Tous les projets"
            onClick={(event) => {
              event.preventDefault();
              setPage("projects");
            }}
          >
            <img className="nn-appbar-icon" src={logoApp} alt="" />
          </a>
          <Menu align="left" width={280} className="flex min-h-[40px] min-w-0 items-center gap-1.5 rounded-lg px-2 text-[15px] font-bold text-ink hover:bg-surface-3"
            trigger={<><span className="max-w-[240px] truncate">{inProject ? project.name : "ProtoLab"}</span><ChevronDown className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden /></>}>
            {(close) => {
              const go = (next: Page) => () => {
                close();
                setPage(next);
              };
              return (
                <>
                  <MenuEntry icon={<FolderOpen className="h-4 w-4" />} current={page === "projects"} onClick={go("projects")}>Tous les projets</MenuEntry>
                  <MenuEntry icon={<Palette className="h-4 w-4" />} current={page === "libraries"} onClick={go("libraries")}>Design system</MenuEntry>
                  <MenuLine />
                  <MenuEntry icon={<Settings className="h-4 w-4" />} current={page === "settings"} onClick={go("settings")}
                    hint={health ? (llmReady ? `IA connectée : ${health.model}` : "IA non configurée") : undefined}>Paramètres</MenuEntry>
                  <MenuEntry icon={theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} onClick={toggleTheme}>{theme === "dark" ? "Mode clair" : "Mode sombre"}</MenuEntry>
                </>
              );
            }}
          </Menu>
        </div>
        {inProject && (
          <nav aria-label="Projet" className="inline-flex h-10 shrink-0 rounded-[10px] bg-surface-3 p-[3px]">
            {([["editor", "Prototype"], ["tests", "Tests"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-current={page === value ? "page" : undefined} onClick={() => setPage(value)}
                className={`rounded-lg px-4 text-sm font-medium sm:px-5 ${page === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}>{label}</button>
            ))}
          </nav>
        )}
        <div ref={setBar} className={`flex items-center justify-end gap-1.5 md:min-h-[60px] md:flex-1 ${page === "editor" ? "min-h-[52px] basis-full md:basis-0" : ""}`} />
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
        <EditorPage key={projectId} projectId={projectId} bar={bar} llmReady={llmReady} vision={Boolean(health?.vision)} onTry={(screen) => { setTryFrom(screen); navigate({ page: "play", project: projectId }); }} onSettings={() => setPage("settings")} />
      )}
    </div>
  );
}
