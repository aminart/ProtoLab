import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { api, downloadExport, downloadTest } from "../lib/api";
import { plural } from "../lib/files";
import type { ProjectOverview, SessionSummary, Structure, TestsView, UserTest, VersionInfo } from "../lib/types";
import { navigate, useRoute } from "../lib/route";
import { usePersistentState } from "../lib/usePersistentState";
import { ParticipantTest } from "../player/ParticipantTest";
import type { Model } from "../player/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { Fold } from "./editor/Palette";
import { VersionsPanel } from "./editor/SidePanels";
import { ProfilesPanel } from "./editor/SourcesPanel";
import { ResultsPanel } from "./tests/ResultsPanel";
import { SessionPanel } from "./tests/SessionPanel";
import { TaskCard, type TestChange } from "./tests/TaskCard";
import { Text } from "./tests/common";
import { useToast } from "./Toasts";
import { BusyButton, Empty, Menu, MenuEntry, MenuLine } from "./ui";

/**
 * L'onglet Tests : dire ce que doit faire le participant, lui envoyer le test dans un fichier, déposer
 * le fichier de résultats qu'il renvoie. Le prototype est figé tout seul à chaque envoi s'il a changé.
 */
export function TestsPage({ projectId, onTest }: { projectId: string; onTest: (versionId: string) => void }) {
  const toast = useToast();
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [view, setView] = useState<TestsView | null>(null);
  const [structure, setStructure] = useState<Structure | null>(null);
  const [storedTest, storeTest] = usePersistentState<string | null>(`test:${projectId}`, null);
  // Where one is comes from the address; the last test serves when it does not say.
  const route = useRoute();
  const testId = route?.test ?? storedTest;
  const sessionId = route?.session ?? null;
  const show = (change: { test?: string | null; session?: string | null }, replace = false) => {
    const next = { test: testId, session: null, ...change };
    storeTest(next.test);
    navigate({ page: "tests", project: projectId, ...next }, replace);
  };
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [preview, setPreview] = useState<{ model: Model; test: UserTest } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<{ kind: "test" | "version"; id: string; name: string } | null>(null);
  const saving = useRef(0);
  const queue = useRef(Promise.resolve());
  const test = view?.tests.find((item) => item.id === testId) ?? view?.tests[0] ?? null;

  const load = useCallback(async () => {
    const [overview, tests, screens] = await Promise.all([api.project(projectId), api.tests(projectId), api.structure(projectId)]);
    setProject(overview);
    setStructure(screens);
    setView(tests);
  }, [projectId]);
  useEffect(() => {
    load().catch((error: Error) => toast("error", error.message));
  }, [load, toast]);
  const current = test?.id;
  const loadSessions = useCallback(async () => setSessions(current ? await api.sessions(projectId, current) : []), [projectId, current]);
  useEffect(() => setSessions(null), [current]);
  useEffect(() => {
    if (!sessionId) loadSessions().catch(() => setSessions([]));
  }, [loadSessions, sessionId]);
  useEffect(() => {
    // The address names the test shown, also when it did not say or named one that is gone.
    if (current && route?.page === "tests" && route.test !== current) show({ test: current }, true);
  });
  const version = test?.version_id;
  const versionExists = project?.versions.some((item) => item.id === version);
  useEffect(() => {
    setModel(null);
    if (!version || !versionExists) return;
    let cancelled = false;
    api.version(projectId, version).then((answer) => !cancelled && setModel(answer)).catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, version, versionExists]);

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    try {
      await work();
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  /** Freezes the prototype as it is now. */
  const freeze = async (label: string): Promise<VersionInfo> => {
    const frozen = await api.freeze(projectId, label);
    setProject((value) => (value ? { ...value, versions: [frozen, ...value.versions] } : value));
    return frozen;
  };
  const create = (flow: { id: string; name: string } | null) => run(`create:${flow?.id ?? ""}`, async () => {
    const name = flow?.name ?? `Test ${(view?.tests.length ?? 0) + 1}`;
    const frozen = await freeze(name);
    try {
      const created = await api.createTest(projectId, { name, version_id: frozen.id, flow_id: flow?.id });
      await load();
      show({ test: created.id });
    } catch (error) {
      await api.deleteVersion(projectId, frozen.id).catch(() => undefined);
      throw error;
    }
  });
  // Two changes in a row (a field left by clicking « Ajouter une tâche »): the second starts from the
  // first, shown at once, and the saves go one after the other.
  const latest = useRef(test);
  if (latest.current?.id !== test?.id || !saving.current) latest.current = test;
  const saveTest = (change: TestChange): Promise<void> => {
    const from = latest.current;
    if (!from) return Promise.resolve();
    const values = typeof change === "function" ? change(from) : change;
    const next = { ...from, ...values };
    latest.current = next;
    const show = (shown: UserTest) => setView((value) => value && { ...value, tests: value.tests.map((item) => (item.id === shown.id ? { ...shown, sessions: item.sessions } : item)) });
    show(next);
    saving.current++;
    queue.current = queue.current.then(async () => {
      try {
        const saved = await api.updateTest(projectId, from.id, values);
        if (saving.current === 1) show(saved);
      } catch (error) {
        toast("error", (error as Error).message);
        if (saving.current === 1) await load().catch(() => undefined);
      } finally {
        saving.current--;
      }
    });
    return queue.current;
  };

  /** The test ready to be shown: its instructions written, on the prototype as it is now. */
  const ready = async (): Promise<UserTest | null> => {
    const asked = latest.current;
    if (!asked) return null;
    const silent = asked.tasks.find((task) => !task.instruction.trim());
    if (silent) {
      toast("error", "Écrivez d’abord ce que doit faire le participant.");
      document.getElementById(`task-${silent.id}`)?.focus();
      return null;
    }
    await queue.current;
    const known = project?.versions.some((item) => item.id === asked.version_id);
    if (!known || (await api.freshness(projectId, asked.id)).changed) {
      const frozen = await freeze(`${asked.name} (${(project?.versions.length ?? 0) + 1})`);
      await saveTest({ version_id: frozen.id, version_label: frozen.label });
    }
    return latest.current;
  };
  const importResults = (files: File[]) => run("import", async () => {
    const { imported, import_errors } = await api.importResults(projectId, files);
    for (const error of import_errors) toast("error", `${error.file} : ${error.message}`);
    const elsewhere = imported.filter((item) => item.test !== test?.id);
    const here = imported.length - elsewhere.length;
    if (here) toast("success", `${plural(here, "résultat ajouté", "résultats ajoutés")}.`);
    for (const item of elsewhere) toast("success", `Résultat ajouté au test « ${item.test_name} ».`, { label: "L’ouvrir", run: () => show({ test: item.test }) });
    if (imported.length) await Promise.all([load(), loadSessions()]);
  });

  if (!project || !view) return <main className="px-7 py-12 text-ink-muted">Chargement des tests…</main>;

  if (preview) {
    const { test: shown, model: seen } = preview;
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-[#E4E7EC]">
        <ParticipantTest preview model={seen} setup={{ project: projectId, test: shown.id, copy: "", version: shown.version_id, version_label: shown.version_label, profile: shown.profile, scenario: shown.scenario, device: shown.device, tasks: shown.tasks }} />
        <button type="button" className="btn-secondary btn-sm fixed right-3 top-3 z-20" onClick={() => setPreview(null)}>Quitter</button>
      </div>
    );
  }

  const flows = view.flows.filter((flow) => flow.linked);
  return (
    <main className={`mx-auto flex w-full flex-col gap-5 px-4 py-8 sm:px-7 ${sessionId ? "max-w-[1000px]" : "max-w-[820px]"}`}>
      {!test ? (
        <Empty title="Faites essayer votre prototype" action={(
          <div className="flex flex-wrap justify-center gap-2">
            <BusyButton busy={busy === "create:"} disabled={busy !== null} onClick={() => void create(null)}>Créer un test</BusyButton>
            {flows.map((flow) => <BusyButton key={flow.id} className="btn-secondary" busy={busy === `create:${flow.id}`} disabled={busy !== null} onClick={() => void create(flow)}>Partir de « {flow.name} » (Mapline)</BusyButton>)}
          </div>
        )}>
          Vous écrivez ce que la personne doit faire, vous lui envoyez un fichier, elle vous renvoie ses résultats.
        </Empty>
      ) : sessionId ? (
        <SessionPanel key={sessionId} projectId={projectId} sessionId={sessionId} onBack={() => show({ session: null })} onDeleted={() => { show({ session: null }, true); void load(); }} />
      ) : (
        <>
          <div className="flex items-center gap-1">
            <label className="group relative min-w-0 flex-1">
              <Text key={test.id} className="w-full truncate rounded-lg border border-transparent bg-transparent py-1 pr-9 text-[26px] font-bold text-ink hover:border-line-strong focus:border-accent focus:bg-surface focus:px-2 focus:outline-none" label="Nom du test" value={test.name} onSave={(name) => saveTest({ name })} />
              <Pencil className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle opacity-0 group-hover:opacity-100 group-focus-within:opacity-0" aria-hidden />
            </label>
            <Menu className="btn-ghost btn-sm" width={300} trigger={<>Tests<ChevronDown className="h-4 w-4" aria-hidden /></>}>
              {(close) => (
                <>
                  {view.tests.map((item) => <MenuEntry key={item.id} current={item.id === test.id} hint={item.sessions ? plural(item.sessions, "participant", "participants") : "Pas encore de résultats"} onClick={() => { close(); show({ test: item.id }); }}>{item.name}</MenuEntry>)}
                  <MenuLine />
                  <MenuEntry icon={<Plus className="h-4 w-4" />} disabled={busy !== null} onClick={() => { close(); void create(null); }}>Nouveau test</MenuEntry>
                  {flows.map((flow) => <MenuEntry key={flow.id} icon={<Plus className="h-4 w-4" />} disabled={busy !== null} onClick={() => { close(); void create(flow); }}>Partir de « {flow.name} » (Mapline)</MenuEntry>)}
                  <MenuLine />
                  <MenuEntry icon={<Trash2 className="h-4 w-4" />} onClick={() => { close(); setToDelete({ kind: "test", id: test.id, name: test.name }); }}>Supprimer ce test</MenuEntry>
                </>
              )}
            </Menu>
          </div>
          <TaskCard key={test.id} test={test} model={model} profiles={project.profiles} busy={busy} onSave={saveTest}
            onDownload={() => void run("download", async () => {
              const asked = await ready();
              if (!asked) return;
              await downloadTest(projectId, asked.id);
              toast("success", "Test téléchargé. Envoyez ce fichier aux participants : le même sert pour tous.");
            })}
            onPreview={() => void run("preview", async () => {
              const asked = await ready();
              if (asked) setPreview({ test: asked, model: await api.version(projectId, asked.version_id) });
            })}>
            {structure && (
              <Fold title={`Profils de test${project.profiles.length ? ` (${project.profiles.length})` : ""}`}>
                <ProfilesPanel project={project} structure={structure} onChanged={load} onRemoved={(message) => toast("info", message)} />
              </Fold>
            )}
            <Fold title={`Versions gardées (${project.versions.length})`}>
              <VersionsPanel versions={project.versions} busy={busy}
                onFreeze={(label) => run("freeze", async () => { const frozen = await freeze(label); toast("success", `« ${frozen.label} » gardée.`); })}
                onTest={onTest}
                onExport={(id) => void run(`export:${id}`, () => downloadExport(projectId, id))}
                onDelete={(item) => setToDelete({ kind: "version", id: item.id, name: item.label })} />
            </Fold>
          </TaskCard>
          <ResultsPanel key={`results-${test.id}`} projectId={projectId} test={test} sessions={sessions} busy={busy === "import"} onFiles={(files) => void importResults(files)} onOpen={(session) => show({ session })} />
        </>
      )}

      <ConfirmDialog open={toDelete !== null} title={toDelete?.kind === "test" ? "Supprimer ce test ?" : "Supprimer cette version ?"} confirmLabel="Supprimer" onCancel={() => setToDelete(null)}
        onConfirm={() => void run("delete", async () => {
          if (!toDelete) return;
          if (toDelete.kind === "test") await api.deleteTest(projectId, toDelete.id);
          else await api.deleteVersion(projectId, toDelete.id);
          setToDelete(null);
          await load();
        })}>
        {toDelete?.kind === "test"
          ? <p>« {toDelete.name} » et tous ses résultats seront effacés de ce poste. Les fichiers de résultats qui arriveraient ensuite ne pourront plus être lus.</p>
          : <p>« {toDelete?.name} » ne pourra plus être montrée. Les résultats restent, sans l’image des écrans. Les fichiers déjà envoyés restent utilisables.</p>}
      </ConfirmDialog>
    </main>
  );
}
