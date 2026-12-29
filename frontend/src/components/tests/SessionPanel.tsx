import { useEffect, useState } from "react";
import { ArrowLeft, Trash2, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { TaskResult, TestSession } from "../../lib/types";
import type { Model } from "../../player/types";
import { ConfirmDialog } from "../ConfirmDialog";
import { Fold } from "../editor/Palette";
import { useToast } from "../Toasts";
import { ClickLegend, NOTES, RESULTS, ScreenPreview, Text, clock, describeEvent, duration } from "./common";

/** Ce qu'a fait un participant : ses résultats, ses clics écran par écran, et vos notes. */
export function SessionPanel({ projectId, sessionId, onBack, onDeleted }: { projectId: string; sessionId: string; onBack: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [session, setSession] = useState<TestSession | null>(null);
  const [model, setModel] = useState<Model | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [stuck, setStuck] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    api.session(projectId, sessionId).then(setSession).catch((error: Error) => {
      toast("error", error.message);
      onBack();
    });
  }, [projectId, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = session?.version_id;
  useEffect(() => {
    if (version) api.version(projectId, version).then(setModel).catch(() => setModel(null));
  }, [projectId, version]);
  const act = async (work: Promise<TestSession>): Promise<boolean> => {
    try {
      setSession(await work);
      return true;
    } catch (error) {
      toast("error", (error as Error).message);
      return false;
    }
  };

  if (!session) return <p className="py-10 text-ink-muted">Chargement…</p>;
  const seen = [...new Set(session.events.filter((event) => event.type === "screen").map((event) => event.overlay ?? event.screen!))];
  // Where a task failed says the most.
  const shown = chosen ?? session.runs.find((run) => run.result === "fail" && run.last_screen)?.last_screen ?? seen[0] ?? null;
  const clicks = session.events.filter((event) => (event.type === "click" || event.type === "miss") && (event.overlay ?? event.screen) === shown && event.x !== undefined && event.y !== undefined)
    .map((event) => ({ x: event.x!, y: event.y!, miss: event.type === "miss", label: event.label }));

  return (
    <div className="flex flex-col gap-5">
      <button type="button" className="btn-ghost btn-sm -ml-3 self-start" onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden />Tous les résultats</button>
      <div className="flex items-center gap-3">
        <Text className="input-area max-w-[320px] text-lg font-bold" label="Nom du participant" value={session.participant} onSave={(participant) => act(api.updateSession(projectId, session.id, { participant }))} />
        <button type="button" className="nn-icon-btn ml-auto hover:text-danger-text" aria-label="Supprimer ces résultats" title="Supprimer ces résultats" onClick={() => setRemoving(true)}><Trash2 className="h-4 w-4" aria-hidden /></button>
      </div>

      <section className="card divide-y divide-line">
        {session.runs.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
            <div className="min-w-[200px] flex-1">
              <p className="text-sm font-medium text-ink">{session.tasks.find((task) => task.id === run.id)?.instruction || run.title}</p>
              <p className="text-[13px] text-ink-muted">{run.started ? `${duration(run.duration)} · ${plural(run.clicks, "clic", "clics")}, dont ${run.misses} sans effet` : "Pas commencée"}{run.detours.length > 0 && ` · hors du chemin attendu : ${[...new Set(run.detours)].map((id) => session.screens[id] ?? id).join(", ")}`}</p>
            </div>
            {run.started && (
              <select aria-label={`Résultat : ${run.title}`} className="input-area w-auto" value={run.result ?? ""} onChange={(event) => void act(api.updateSession(projectId, session.id, { task: run.id, result: event.target.value as TaskResult }))}>
                {!run.result && <option value="">À préciser</option>}
                {RESULTS.map((result) => <option key={result.id} value={result.id}>{result.label}</option>)}
              </select>
            )}
          </div>
        ))}
      </section>

      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card flex min-w-0 flex-col gap-3 p-5">
          <select aria-label="Écran" className="input-area" value={shown ?? ""} onChange={(event) => setChosen(event.target.value)}>
            {seen.map((id) => <option key={id} value={id}>{session.screens[id] ?? id}</option>)}
          </select>
          {model === null && <p className="text-sm text-ink-muted">Le prototype testé a été supprimé : ses écrans ne peuvent plus être montrés, les résultats restent.</p>}
          {shown && model && <div className="max-h-[560px] overflow-y-auto rounded-lg bg-surface-3 p-3"><ScreenPreview model={model} screen={shown} device={session.device} clicks={clicks} /></div>}
          {clicks.length > 0 && <ClickLegend />}
        </section>

        <section className="card flex min-w-0 flex-col gap-3 p-5">
          <form className="flex flex-col gap-3" onSubmit={async (event) => {
            event.preventDefault();
            if (note.trim() && await act(api.addNote(projectId, session.id, { kind: stuck ? "block" : "note", text: note, screen: shown }))) {
              setNote("");
              setStuck(false);
            }
          }}>
            <label className="flex flex-col gap-2 text-base font-bold text-ink">Vos notes
              <textarea className="input-area min-h-[72px] font-normal" placeholder={shown ? `Sur « ${session.screens[shown] ?? shown} »` : ""} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <button type="submit" className="btn-soft btn-sm" disabled={!note.trim()}>Ajouter la note</button>
              <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={stuck} onChange={(event) => setStuck(event.target.checked)} />Bloqué ici</label>
            </div>
          </form>
          {session.notes.map((item) => (
            <div key={item.id} className="flex items-start gap-2 border-t border-line pt-3 text-sm text-ink">
              <span className="min-w-0 flex-1">
                {item.kind !== "note" && <span className={`chip mr-1.5 ${NOTES.find((kind) => kind.id === item.kind)?.chip ?? ""}`}>{NOTES.find((kind) => kind.id === item.kind)?.label}</span>}
                {item.text}{item.screen && <span className="text-ink-subtle"> · {session.screens[item.screen] ?? ""}</span>}
              </span>
              <button type="button" className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-subtle hover:text-danger-text" aria-label="Retirer la note" onClick={() => void act(api.deleteNote(projectId, session.id, item.id))}><X className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
          ))}
          <Fold title="Tout ce qu’il a fait">
            <div className="max-h-[360px] overflow-y-auto">
              {session.events.map((event, index) => (
                <p key={index} className={`flex gap-2 py-1 text-[13px] ${event.type === "miss" || event.type === "error" ? "text-danger-text" : "text-ink"}`}><span className="w-10 shrink-0 tabular-nums text-ink-subtle">{clock(event.t)}</span>{describeEvent(event, session)}</p>
              ))}
            </div>
          </Fold>
        </section>
      </div>

      <ConfirmDialog open={removing} title="Supprimer ces résultats ?" confirmLabel="Supprimer" onCancel={() => setRemoving(false)}
        onConfirm={async () => {
          try {
            await api.deleteSession(projectId, session.id);
            onDeleted();
          } catch (error) {
            toast("error", (error as Error).message);
          }
        }}>
        <p>Les clics et les notes de « {session.participant} » seront effacés de ce poste. Le fichier reçu peut être importé de nouveau.</p>
      </ConfirmDialog>
    </div>
  );
}
