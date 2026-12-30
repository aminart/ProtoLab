import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { SessionSummary, Synthesis, UserTest } from "../../lib/types";
import type { Model } from "../../player/types";
import { Fold } from "../editor/Palette";
import { useToast } from "../Toasts";
import { FileDrop } from "../ui";
import { ClickLegend, NOTES, RESULTS, ScreenPreview, duration } from "./common";

/** Une cellule de tableur : jamais lue comme une formule. */
function cell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function save(name: string, rows: unknown[][]) {
  const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const RANK = { block: 0, friction: 1, fluid: 2 };

/** Les résultats : les fichiers reçus à déposer, qui a réussi, et là où ça coince, écran par écran. */
export function ResultsPanel({ projectId, test, sessions, busy, onFiles, onOpen }: {
  projectId: string;
  test: UserTest;
  /** Null until they are read. */
  sessions: SessionSummary[] | null;
  busy: boolean;
  onFiles: (files: File[]) => void;
  onOpen: (sessionId: string) => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<Synthesis | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  useEffect(() => {
    if (!sessions) return;
    let cancelled = false;
    api.synthesis(projectId, test.id).then((answer) => !cancelled && setData(answer)).catch((error: Error) => toast("error", error.message));
    return () => { cancelled = true; };
  }, [projectId, test.id, sessions, toast]);
  // The screens as the participants saw them: the version of the latest results.
  const version = sessions?.find((session) => session.started_at)?.version_id;
  useEffect(() => {
    if (version) api.version(projectId, version).then(setModel).catch(() => setModel(null));
  }, [projectId, version]);
  const screens = useMemo(() => [...(data?.screens ?? [])].sort((a, b) => RANK[a.level] - RANK[b.level]), [data]);
  const screen = screens.find((item) => item.id === selected) ?? screens[0] ?? null;

  const exportResults = async () => {
    try {
      const all = await Promise.all((sessions ?? []).filter((item) => item.started_at).map((item) => api.session(projectId, item.id)));
      save(`${test.name}-resultats.csv`, [
        ["Participant", "Version", "Tâche", "Résultat", "Durée (s)", "Clics", "Sans effet", "Saisies refusées", "Écrans hors chemin"],
        ...all.flatMap((session) => session.runs.filter((run) => run.started).map((run) => [
          session.participant, session.version_label, taskName(run.id, run.title), RESULTS.find((item) => item.id === run.result)?.label ?? "", Math.round((run.duration ?? 0) / 1000),
          run.clicks, run.misses, run.errors, [...new Set(run.detours)].map((id) => session.screens[id] ?? id).join(", "),
        ])),
        [],
        ["Participant", "Écran", "Type de note", "Note"],
        ...all.flatMap((session) => session.notes.map((note) => [session.participant, session.screens[note.screen ?? ""] ?? "", NOTES.find((item) => item.id === note.kind)?.label ?? "", note.text])),
      ]);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  /** What the task asks says more than « Tâche 1 ». */
  const taskName = (id: string, title: string) => test.tasks.find((task) => task.id === id)?.instruction || title;
  const drop = <FileDrop compact={Boolean(data?.sessions)} multiple accept=".json,application/json" busy={busy} label="Déposez ici les fichiers de résultats reçus" onFiles={onFiles} />;

  if (!sessions || (sessions.length && !data)) return <section className="card p-6 text-sm text-ink-muted">Chargement des résultats…</section>;
  if (!data?.sessions) {
    return (
      <section className="card flex flex-col gap-4 p-5 sm:p-6">
        <h2 className="text-base font-bold text-ink">Résultats</h2>
        {drop}
      </section>
    );
  }
  const quotes = data.quotes.filter((quote) => !quote.screen);
  return (
    <>
      <section className="card">
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <h2 className="text-lg font-bold text-ink">{data.succeeded === 0 ? "Aucun participant n’a" : plural(data.succeeded, "participant", "participants")}{data.succeeded > 0 && ` sur ${data.sessions} ${data.succeeded > 1 ? "ont" : "a"}`} {test.tasks.length > 1 ? "tout réussi" : "réussi"}</h2>
          {data.versions.length > 1 && <p className="rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text">Le prototype a changé entre deux envois : tous les participants n’ont pas vu exactement la même chose.</p>}
          {drop}
        </div>
        {sessions.map((session) => (
          <button key={session.id} type="button" onClick={() => onOpen(session.id)} className="flex w-full items-center gap-3 border-t border-line px-5 py-3 text-left text-sm last:rounded-b-xl hover:bg-surface-3 sm:px-6">
            <span className="min-w-[56px] font-medium text-ink">{session.participant}</span>
            <Outcome session={session} />
            <span className="ml-auto text-[13px] text-ink-muted">{duration(session.time)}</span>
            <ChevronRight className="h-4 w-4 text-ink-subtle" aria-hidden />
          </button>
        ))}
      </section>

      {screen && (
        <section className="card flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="flex-1 text-lg font-bold text-ink">{screens[0].level === "fluid" ? "Aucun écran ne coince" : "Là où ça coince"}</h2>
            {screens.length > 1 && (
              <select aria-label="Écran" className="input-area w-auto max-w-full" value={screen.id} onChange={(event) => setSelected(event.target.value)}>
                {screens.map((item) => <option key={item.id} value={item.id}>{item.name}{item.level === "block" ? " · bloque" : item.level === "friction" ? " · gêne" : ""}</option>)}
              </select>
            )}
          </div>
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-2 text-sm text-ink">
              <h3 className="text-[15px] font-bold">{screen.name}</h3>
              <p className="text-ink-muted">{screen.reasons.length ? screen.reasons.join(" · ") : `Vu par ${plural(screen.visitors, "participant", "participants")}, sans difficulté repérée`}</p>
              {screen.notes.map((note) => <p key={note.id}>{note.kind === "quote" ? `« ${note.text} »` : note.text || NOTES.find((item) => item.id === note.kind)?.label} <span className="text-ink-subtle">{note.participant}</span></p>)}
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              {model && <div className="max-h-[560px] overflow-y-auto rounded-lg bg-surface-3 p-4"><ScreenPreview model={model} screen={screen.id} device={test.device} clicks={screen.clicks} /></div>}
              {screen.clicks.length > 0 && <ClickLegend />}
              {screen.clicks.length > 0 && data.versions.length > 1 && <p className="hint">La place des clics peut avoir changé d’une version à l’autre.</p>}
            </div>
          </div>
        </section>
      )}

      <section className="card flex flex-col gap-4 p-5 sm:p-6">
        {quotes.length > 0 && (
          <div className="flex flex-col gap-2 pb-2">
            <h2 className="text-lg font-bold text-ink">Ce qu’ils en disent</h2>
            {quotes.map((quote) => <p key={quote.id} className="text-sm text-ink">« {quote.text} » <span className="text-ink-subtle">{quote.participant}</span></p>)}
          </div>
        )}
        <Fold plain={!quotes.length} title="Chiffres détaillés et export">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-[13px] text-ink-muted">
                <tr>{["Tâche", "Réussi", "Avec aide", "Pas réussi", "Temps médian", "Hors chemin"].map((title) => <th key={title} scope="col" className="py-2 pr-4 font-medium">{title}</th>)}</tr>
              </thead>
              <tbody>
                {data.tasks.map((task) => (
                  <tr key={task.id} className="border-t border-line align-top">
                    <th scope="row" className="max-w-[260px] py-2.5 pr-4 font-medium text-ink">{taskName(task.id, task.title)}</th>
                    <td className="py-2.5 pr-4">{task.success}</td><td className="py-2.5 pr-4">{task.help}</td><td className="py-2.5 pr-4">{task.fail}</td>
                    <td className="whitespace-nowrap py-2.5 pr-4">{duration(task.time)}</td><td className="py-2.5 pr-4">{task.detoured} sur {task.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn-secondary btn-sm self-start" onClick={() => void exportResults()}><Download className="h-4 w-4" aria-hidden />Exporter en tableur (.csv)</button>
        </Fold>
      </section>
    </>
  );
}

function Outcome({ session }: { session: SessionSummary }) {
  if (session.tasks > 1) {
    const done = session.success + session.help;
    return <span className={`chip ${done === session.tasks ? "chip-success" : done ? "chip-warning" : "chip-danger"}`}>{done} sur {session.tasks} réussies</span>;
  }
  const result = RESULTS.find((item) => session[item.id] > 0);
  return <span className={`chip ${result?.chip ?? ""}`}>{result?.label ?? "Pas terminé"}</span>;
}
