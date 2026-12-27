import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, SkipForward, Square, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { NoteKind, TaskResult, TestSession } from "../../lib/types";
import type { Model } from "../../player/types";
import { useToast } from "../Toasts";
import { ChoiceDialog, ConfirmDialog } from "../ConfirmDialog";
import { ClickLegend, NOTES, RESULTS, ScreenPreview, clock, describeEvent, duration } from "./common";
import { Text } from "./PreparePanel";

/** Une séance : suivie en direct pendant que le participant utilise l'autre fenêtre, relue ensuite. */
export function SessionPanel({ projectId, sessionId, onBack, onDeleted }: { projectId: string; sessionId: string; onBack: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [session, setSession] = useState<TestSession | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [now, setNow] = useState(Date.now());
  const [note, setNote] = useState("");
  const [removing, setRemoving] = useState(false);
  const [ending, setEnding] = useState(false);
  const [screen, setScreen] = useState<string | null>(null);
  const live = Boolean(session && !session.ended_at);

  const load = useCallback(() => api.session(projectId, sessionId).then(setSession), [projectId, sessionId]);
  useEffect(() => {
    load().catch((error: Error) => toast("error", error.message));
  }, [load, toast]);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      load().catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [live, load]);
  const version = session?.version_id;
  useEffect(() => {
    if (version) api.version(projectId, version).then(setModel).catch(() => setModel(null));
  }, [projectId, version]);

  const currentTask = session?.runs.find((run) => run.id === session.now.task);
  const finish = async (result?: TaskResult) => {
    setEnding(false);
    await act(api.updateSession(projectId, sessionId, { ...(result && currentTask ? { task: currentTask.id, result } : {}), ended: true }));
  };
  const act = async (work: Promise<TestSession>) => {
    try {
      setSession(await work);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const journal = useMemo(() => {
    if (!session) return [];
    const rows = [
      ...session.events.map((event, index) => ({ key: `e${index}`, t: event.t, screen: event.overlay ?? event.screen ?? null, text: describeEvent(event, session), miss: event.type === "miss" || event.type === "error", note: null as null | (typeof session.notes)[number] })),
      ...session.notes.map((item) => ({ key: item.id, t: item.t, screen: item.screen, text: item.text, miss: false, note: item })),
    ];
    return rows.sort((a, b) => b.t - a.t);
  }, [session]);

  if (!session) return <p className="py-10 text-ink-muted">Chargement de la séance…</p>;
  const shown = live ? session.now.screen : screen ?? session.now.screen;
  const connected = session.seen_at !== null && now - Date.parse(session.seen_at) < 120000;
  const link = `/?seance=${encodeURIComponent(`${projectId}.${session.id}`)}`;
  const addNote = async (kind: NoteKind) => {
    await act(api.addNote(projectId, session.id, { kind, text: note, screen: live ? null : shown }));
    setNote("");
  };
  const clicks = session.events.filter((event) => (event.type === "click" || event.type === "miss") && (event.overlay ?? event.screen) === shown && event.x !== undefined && event.y !== undefined)
    .map((event) => ({ x: event.x!, y: event.y!, miss: event.type === "miss", label: event.label }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost btn-sm" onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden />Séances</button>
        <Text className="input-area w-[180px] font-bold" label="Participant" value={session.participant} onSave={(participant) => act(api.updateSession(projectId, session.id, { participant }))} />
        <span className={`chip ${live && session.started_at ? "chip-accent" : ""}`}>{live ? (session.started_at ? `En cours · ${clock(now - Date.parse(session.started_at))}` : "Pas commencée") : "Terminée"}</span>
        <span className="chip">{session.version_label}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {live && currentTask && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => void act(api.updateSession(projectId, session.id, { command: "next" }))}><SkipForward className="h-4 w-4" aria-hidden />Arrêter cette tâche</button>
          )}
          {live && session.started_at && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => (currentTask && !currentTask.result_by ? setEnding(true) : void finish())}><Square className="h-4 w-4" aria-hidden />Terminer la séance</button>
          )}
          <button type="button" className="nn-icon-btn hover:text-danger-text" aria-label="Supprimer la séance" title="Supprimer la séance" onClick={() => setRemoving(true)}><Trash2 className="h-4 w-4" aria-hidden /></button>
        </div>
      </div>

      {live && !connected && (
        <div className="card flex flex-wrap items-center gap-4 p-5">
          <div className="min-w-[240px] flex-1">
            <h2 className="text-[17px] font-bold text-ink">{session.started_at ? "La fenêtre du participant ne répond plus" : "Ouvrez la fenêtre du participant"}</h2>
            <p className="mt-1 text-sm text-ink-muted">{session.started_at ? "Rouvrez-la : la séance reprend à la tâche en cours." : "Placez-la sur l’écran du participant, ou partagez-la en visio. Ce que vous notez ici ne s’y voit pas."}</p>
          </div>
          <a className="btn-primary" href={link} target="_blank" rel="noopener"><ExternalLink className="h-4 w-4" aria-hidden />Ouvrir la fenêtre</a>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="flex min-w-0 flex-col gap-3">
          <div className="card flex flex-col gap-3 p-4">
            <h2 className="text-[15px] font-bold text-ink">{live ? "Écran affiché" : "Écrans et clics"}</h2>
            {!live && (
              <select aria-label="Écran" className="input-area" value={shown ?? ""} onChange={(event) => setScreen(event.target.value)}>
                {[...new Set(session.events.filter((event) => event.type === "screen").map((event) => event.overlay ?? event.screen!))].map((id) => <option key={id} value={id}>{session.screens[id] ?? id}</option>)}
              </select>
            )}
            {live && shown && <p className="text-sm font-medium text-ink">{session.screens[shown] ?? shown}</p>}
            {shown && model ? <div className="max-h-[560px] overflow-y-auto rounded-lg bg-surface-3 p-3"><ScreenPreview model={model} screen={shown} device={session.device} clicks={clicks} /></div>
              : <p className="text-sm text-ink-muted">{model || !session.started_at ? "Rien encore : le participant n’a pas commencé." : "La version testée a été supprimée : les écrans ne peuvent plus être montrés, les résultats restent."}</p>}
            {clicks.length > 0 && <ClickLegend />}
          </div>
        </section>

        <section className="flex min-w-0 flex-col gap-4">
          <div className="card flex flex-col divide-y divide-line">
            {session.runs.map((run, index) => (
              <div key={run.id} className={`flex flex-col gap-2 p-4 ${run.id === session.now.task ? "bg-accent-soft" : ""}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium text-ink">{index + 1} · {run.title}</span>
                  {run.goal && <span className="chip chip-success">objectif atteint</span>}
                  {run.started && <span className="text-[13px] text-ink-muted">{duration(run.duration)} · {plural(run.clicks, "clic", "clics")}{run.clicks > 0 && `, dont ${run.misses} sans effet`}{run.ease ? ` · facilité ${run.ease}/7` : ""}</span>}
                </div>
                {run.detours.length > 0 && <p className="text-[13px] text-ink-muted">Hors du chemin attendu : {[...new Set(run.detours)].map((id) => session.screens[id] ?? id).join(", ")}</p>}
                {run.started && (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Résultat : ${run.title}`}>
                    {RESULTS.map((result) => (
                      <button key={result.id} type="button" aria-pressed={run.result === result.id} className={run.result === result.id ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                        onClick={() => void act(api.updateSession(projectId, session.id, { task: run.id, result: run.result === result.id && run.result_by ? "" : (result.id as TaskResult) }))}>{result.label}</button>
                    ))}
                    {run.result && !run.result_by && <span className="hint">d’après l’enregistrement</span>}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card flex flex-col gap-3 p-4">
            <label className="flex flex-col gap-1.5 text-[15px] font-bold text-ink">
              Noter{shown ? ` sur « ${session.screens[shown] ?? shown} »` : ""}
              <textarea className="input-area min-h-[64px] font-normal" placeholder="Ce que le participant dit ou fait" value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {NOTES.map((kind) => (
                <button key={kind.id} type="button" className="btn-soft btn-sm" disabled={(kind.id === "quote" || kind.id === "idea") && !note.trim()} onClick={() => void addNote(kind.id)}>{kind.label}</button>
              ))}
            </div>
          </div>

          <div className="card flex max-h-[420px] flex-col overflow-y-auto p-4">
            <h2 className="mb-2 text-[15px] font-bold text-ink">Journal</h2>
            {!journal.length && <p className="text-sm text-ink-muted">Les écrans et les clics s’inscrivent ici d’eux-mêmes.</p>}
            {journal.map((row) => {
              const kind = row.note ? NOTES.find((item) => item.id === row.note!.kind) : null;
              return (
                <div key={row.key} className="flex items-start gap-2 border-t border-line py-1.5 text-[13px] first:border-t-0">
                  <span className="w-10 shrink-0 tabular-nums text-ink-subtle">{clock(row.t)}</span>
                  <span className={`min-w-0 flex-1 ${row.miss ? "text-danger-text" : "text-ink"}`}>
                    {kind && <span className={`chip mr-1.5 ${kind.chip}`}>{kind.label}</span>}
                    {row.text}
                    {row.note?.screen && <span className="text-ink-subtle"> · {session.screens[row.note.screen] ?? ""}</span>}
                  </span>
                  {row.note && <button type="button" className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-subtle hover:text-danger-text" aria-label="Retirer la note" onClick={() => void act(api.deleteNote(projectId, session.id, row.note!.id))}><X className="h-3.5 w-3.5" aria-hidden /></button>}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <ChoiceDialog
        open={ending && Boolean(currentTask)}
        title={`Comment s’est passée « ${currentTask?.title ?? ""} » ?`}
        choices={RESULTS.map((result) => ({ id: result.id, label: result.label }))}
        onChoose={(result) => void finish(result as TaskResult)}
        onCancel={() => setEnding(false)}
      >
        <p>Cette tâche est encore en cours : son résultat compte dans la synthèse. La séance se termine ensuite.</p>
      </ChoiceDialog>
      <ConfirmDialog open={removing} title="Supprimer cette séance ?" confirmLabel="Supprimer" onCancel={() => setRemoving(false)}
        onConfirm={async () => {
          try {
            await api.deleteSession(projectId, session.id);
            onDeleted();
          } catch (error) {
            toast("error", (error as Error).message);
          }
        }}>
        <p>Les clics, les notes et les résultats de « {session.participant} » seront effacés de ce poste et sortiront de la synthèse.</p>
      </ConfirmDialog>
    </div>
  );
}
