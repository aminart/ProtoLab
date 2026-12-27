import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, Pencil, Plus, Trash2, Users } from "lucide-react";
import { api, downloadExport } from "../lib/api";
import { formatDateTime, plural } from "../lib/files";
import type { ProjectOverview, SessionSummary, TestsView, UserTest, VersionInfo } from "../lib/types";
import { navigate, useRoute, type TestStep as Step } from "../lib/route";
import { usePersistentState } from "../lib/usePersistentState";
import type { Model } from "../player/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { VersionsPanel } from "./editor/SidePanels";
import { PreparePanel, Text, type TestChange } from "./tests/PreparePanel";
import { SessionPanel } from "./tests/SessionPanel";
import { SynthesisPanel } from "./tests/SynthesisPanel";
import { useToast } from "./Toasts";
import { BusyButton, Empty, PageHead } from "./ui";

const STEPS: [Step, string][] = [["prepare", "Préparer"], ["sessions", "Séances"], ["synthesis", "Synthèse"]];

/** L'onglet Tests : préparer un test sur une version figée, mener les séances, lire la synthèse. */
export function TestsPage({ projectId, onTest }: { projectId: string; onTest: (versionId: string) => void }) {
  const toast = useToast();
  const [project, setProject] = useState<ProjectOverview | null>(null);
  const [view, setView] = useState<TestsView | null>(null);
  const [storedTest, storeTest] = usePersistentState<string | null>(`test:${projectId}`, null);
  const [storedStep, storeStep] = usePersistentState<Step>(`test-step:${projectId}`, "prepare");
  // Where one is comes from the address; the last place serves when it does not say.
  const route = useRoute();
  const testId = route?.test ?? storedTest;
  const step = route?.step ?? storedStep;
  const sessionId = route?.session ?? null;
  const show = (change: { test?: string | null; step?: Step; session?: string | null }, replace = false) => {
    const next = { test: testId, step, session: null, ...change };
    storeTest(next.test);
    storeStep(next.step);
    navigate({ page: "tests", project: projectId, ...next }, replace);
  };
  const [changed, setChanged] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [model, setModel] = useState<Model | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [participant, setParticipant] = useState("");
  const [toDelete, setToDelete] = useState<{ kind: "test" | "version"; id: string; name: string } | null>(null);
  const saving = useRef(0);
  const queue = useRef(Promise.resolve());
  const test = view?.tests.find((item) => item.id === testId) ?? view?.tests[0] ?? null;

  const load = useCallback(async () => {
    const [overview, tests] = await Promise.all([api.project(projectId), api.tests(projectId)]);
    setProject(overview);
    setView(tests);
  }, [projectId]);
  useEffect(() => {
    load().catch((error: Error) => toast("error", error.message));
  }, [load, toast]);
  const current = test?.id;
  const loadSessions = useCallback(async () => setSessions(current ? await api.sessions(projectId, current) : []), [projectId, current]);
  useEffect(() => {
    loadSessions().catch(() => setSessions([]));
  }, [loadSessions, sessionId]);
  useEffect(() => {
    // The address names the test shown, also when it did not say or named one that is gone.
    if (current && (route?.page === "tests") && (route.test !== current || !route.step)) show({ test: current, session: route.test === current ? sessionId : null }, true);
  });
  const version = test?.version_id;
  const versionExists = project?.versions.some((item) => item.id === version);
  useEffect(() => {
    setModel(null);
    if (version && versionExists) api.version(projectId, version).then(setModel).catch(() => setModel(null));
  }, [projectId, version, versionExists]);

  useEffect(() => {
    setChanged(false);
    if (!current || !version || !versionExists) return;
    let cancelled = false;
    api.freshness(projectId, current).then((answer) => !cancelled && setChanged(answer.changed)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, current, version, versionExists]);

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
    const count = view?.tests.length ?? 0;
    const name = flow?.name ?? `Test ${count + 1}`;
    const frozen = await freeze(name);
    try {
      const created = await api.createTest(projectId, { name, version_id: frozen.id, flow_id: flow?.id });
      await load();
      show({ test: created.id, step: "prepare" });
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

  if (!project || !view) return <main className="px-7 py-12 text-ink-muted">Chargement des tests…</main>;

  const refreeze = () => run("refreeze", async () => {
    if (!test) return;
    const frozen = await freeze(`${test.name} (${project.versions.length + 1})`);
    await saveTest({ version_id: frozen.id, version_label: frozen.label });
    toast("success", "Les prochaines séances montreront le prototype actuel.");
  });
  /** Tasks the participant would start without reading what to do. */
  const silent = test?.tasks.filter((task) => !task.instruction.trim()) ?? [];

  const creators = (
    <div className="flex flex-wrap gap-2">
      {view.flows.map((flow) => (
        <BusyButton key={flow.id} className="btn-secondary btn-sm" busy={busy === `create:${flow.id}`} disabled={!flow.linked} title={flow.linked ? undefined : "Aucune carte de ce flow n’est liée à un écran dans Mapline"} onClick={() => void create(flow)}>
          Depuis le flow « {flow.name} »
        </BusyButton>
      ))}
      <BusyButton className={view.flows.length ? "btn-ghost btn-sm" : "btn-primary btn-sm"} busy={busy === "create:"} onClick={() => void create(null)}><Plus className="h-4 w-4" aria-hidden />{view.flows.length ? "Test sans flow" : "Créer un test"}</BusyButton>
    </div>
  );

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-8 sm:px-7">
      <PageHead title="Tests utilisateurs" subtitle={`${project.name} : préparez les tâches, menez les séances, voyez où ça coince.`} />
      {!view.tests.length ? (
        <Empty title="Aucun test pour l’instant" action={creators}>
          Un test fige le prototype tel qu’il est, puis propose des tâches aux participants. {view.flows.length ? "Un flow de Mapline donne les tâches et le chemin attendu." : "Importez un projet Mapline dans l’onglet Prototype pour partir d’un flow, ou créez les tâches à la main."}
        </Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="flex flex-col gap-2" aria-label="Tests du projet">
            {view.tests.map((item) => (
              <button key={item.id} type="button" aria-current={item.id === test?.id ? "true" : undefined} onClick={() => show({ test: item.id })}
                className={`flex flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-left ${item.id === test?.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-3"}`}>
                <span className="font-medium text-ink">{item.name}</span>
                <span className="text-xs text-ink-subtle">{plural(item.tasks.length, "tâche", "tâches")} · {plural(item.sessions, "séance", "séances")}</span>
              </button>
            ))}
            <details className="mt-1">
              <summary className="cursor-pointer text-sm font-medium text-accent">Nouveau test</summary>
              <div className="mt-2">{creators}</div>
            </details>
          </aside>

          {test && (
            <div className="flex min-w-0 flex-col gap-5">
              <div className="flex flex-wrap items-center gap-3">
                <Pencil className="h-4 w-4 text-ink-subtle" aria-hidden />
                <Text className="input-area min-w-[160px] flex-1 text-lg font-bold" label="Nom du test" value={test.name} onSave={(name) => saveTest({ name })} />
                <button type="button" className="nn-icon-btn hover:text-danger-text" aria-label="Supprimer le test" title="Supprimer le test" onClick={() => setToDelete({ kind: "test", id: test.id, name: test.name })}><Trash2 className="h-4 w-4" aria-hidden /></button>
              </div>
              <div className="flex gap-1 border-b border-line" role="tablist" aria-label="Étapes du test">
                {STEPS.map(([id, label], index) => (
                  <button key={id} type="button" role="tab" aria-selected={step === id} onClick={() => { show({ step: id }); void loadSessions(); }}
                    className={`border-b-2 px-3 py-3 text-sm font-medium ${step === id ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}>{index + 1} · {label}</button>
                ))}
              </div>
              {step === "prepare" && (
                <PreparePanel key={test.id} test={test} model={model} versions={project.versions} changed={changed} busy={busy === "refreeze"} onSave={saveTest}
                  onRefreeze={refreeze} />
              )}
              {step === "sessions" && (sessionId ? (
                <SessionPanel key={sessionId} projectId={projectId} sessionId={sessionId} onBack={() => show({ session: null })} onDeleted={() => { show({ session: null }, true); void load(); }} />
              ) : (
                <div className="flex flex-col gap-4">
                  <form className="card flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => {
                    event.preventDefault();
                    void run("session", async () => {
                      const created = await api.createSession(projectId, test.id, participant);
                      setParticipant("");
                      show({ session: created.id });
                      void load();
                    });
                  }}>
                    <label className="flex min-w-[220px] flex-1 flex-col gap-1.5 text-[13px] font-medium text-ink-muted">Participant
                      <input className="input-area" placeholder={`P${sessions.length + 1}`} value={participant} onChange={(event) => setParticipant(event.target.value)} />
                    </label>
                    <BusyButton type="submit" busy={busy === "session"}><Users className="h-4 w-4" aria-hidden />Nouvelle séance</BusyButton>
                    {silent.length > 0 && (
                      <p className="flex w-full flex-wrap items-center gap-x-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
                        <span className="flex-1">{silent.length === 1 ? `« ${silent[0].title} » n’a pas de consigne : le participant ne lira pas ce qu’il doit faire.` : `${silent.length} tâches n’ont pas de consigne (${silent.map((task) => `« ${task.title} »`).join(", ")}) : le participant ne lira pas ce qu’il doit faire.`}</span>
                        <button type="button" className="min-h-[24px] font-medium underline" onClick={() => show({ step: "prepare" })}>Écrire la consigne</button>
                      </p>
                    )}
                    {changed && (
                      <p className="flex w-full flex-wrap items-center gap-x-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
                        <span className="flex-1">Le prototype a changé depuis la version testée (« {test.version_label} »).</span>
                        <button type="button" className="min-h-[24px] font-medium underline" disabled={busy !== null} onClick={() => void refreeze()}>Reprendre le prototype actuel</button>
                      </p>
                    )}
                    <p className="hint w-full">Préférez un code (P1, P2) au nom de la personne. Les séances restent sur ce poste.</p>
                  </form>
                  {!sessions.length && <p className="text-sm text-ink-muted">Aucune séance pour ce test.</p>}
                  {sessions.map((session) => (
                    <button key={session.id} type="button" onClick={() => show({ session: session.id })} className="card flex flex-wrap items-center gap-3 p-4 text-left hover:bg-surface-3">
                      <span className="min-w-[140px] flex-1"><span className="block font-medium text-ink">{session.participant}</span><span className="text-[13px] text-ink-subtle">{formatDateTime(session.created_at)} · {session.version_label}</span></span>
                      {!session.ended_at && <span className={`chip ${session.started_at ? "chip-accent" : ""}`}>{session.started_at ? "en cours" : "pas commencée"}</span>}
                      {session.success > 0 && <span className="chip chip-success">{session.success} seul</span>}
                      {session.help > 0 && <span className="chip chip-warning">{session.help} avec aide</span>}
                      {session.fail > 0 && <span className="chip chip-danger">{plural(session.fail, "échec", "échecs")}</span>}
                      <span className="text-[13px] text-ink-muted">{session.done} / {plural(session.tasks, "tâche", "tâches")} · {plural(session.notes, "note", "notes")}</span>
                    </button>
                  ))}
                </div>
              ))}
              {step === "synthesis" && <SynthesisPanel key={test.id} projectId={projectId} test={test} sessions={sessions} />}
            </div>
          )}
        </div>
      )}

      <details className="card">
        <summary className="flex cursor-pointer items-center gap-2 px-5 py-4 text-sm font-medium text-ink"><ClipboardList className="h-4 w-4 text-ink-subtle" aria-hidden />Versions figées ({project.versions.length}) : ouvrir, exporter en HTML, supprimer</summary>
        <VersionsPanel versions={project.versions} busy={busy}
          onFreeze={(label) => run("freeze", async () => { const frozen = await freeze(label); toast("success", `« ${frozen.label} » figée.`); })}
          onTest={onTest}
          onExport={(id) => void run(`export:${id}`, () => downloadExport(projectId, id))}
          onDelete={(item) => setToDelete({ kind: "version", id: item.id, name: item.label })} />
      </details>
      <ConfirmDialog open={toDelete !== null} title={toDelete?.kind === "test" ? "Supprimer ce test ?" : "Supprimer cette version ?"} confirmLabel="Supprimer" onCancel={() => setToDelete(null)}
        onConfirm={() => void run("delete", async () => {
          if (!toDelete) return;
          if (toDelete.kind === "test") await api.deleteTest(projectId, toDelete.id);
          else await api.deleteVersion(projectId, toDelete.id);
          setToDelete(null);
          await load();
        })}>
        {toDelete?.kind === "test"
          ? <p>« {toDelete.name} » et toutes ses séances (clics, notes, résultats) seront effacés de ce poste.</p>
          : <p>« {toDelete?.name} » ne pourra plus être montrée. Les résultats des séances restent, sans l’image des écrans. Les exports HTML déjà téléchargés restent utilisables.</p>}
      </ConfirmDialog>
    </main>
  );
}
