import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { SessionSummary, Synthesis, UserTest } from "../../lib/types";
import type { Model } from "../../player/types";
import { useToast } from "../Toasts";
import { Empty } from "../ui";
import { ClickLegend, LEVELS, NOTES, RESULTS, ScreenPreview, duration } from "./common";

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

/** Synthèse : les tâches réussies ou non, et « où ça coince », écran par écran. */
export function SynthesisPanel({ projectId, test, sessions }: { projectId: string; test: UserTest; sessions: SessionSummary[] }) {
  const toast = useToast();
  const [data, setData] = useState<Synthesis | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  useEffect(() => {
    api.synthesis(projectId, test.id).then(setData).catch((error: Error) => toast("error", error.message));
  }, [projectId, test.id, sessions, toast]);
  // The screens as the participants saw them: the version of the latest session.
  const version = sessions.find((session) => session.started_at)?.version_id;
  useEffect(() => {
    if (version) api.version(projectId, version).then(setModel).catch(() => setModel(null));
  }, [projectId, version]);
  const screen = useMemo(() => data?.screens.find((item) => item.id === selected)
    ?? data?.screens.find((item) => item.level === "block") ?? data?.screens.find((item) => item.level === "friction") ?? data?.screens[0] ?? null, [data, selected]);

  if (!data) return <p className="py-10 text-ink-muted">Calcul de la synthèse…</p>;
  if (!data.sessions) return <Empty title="Pas encore de résultats">La synthèse se remplit dès qu’un participant commence une séance.</Empty>;

  const exportResults = async () => {
    try {
      const all = await Promise.all(sessions.filter((item) => item.started_at).map((item) => api.session(projectId, item.id)));
      save(`${test.name}-resultats.csv`, [
        ["Participant", "Version", "Tâche", "Résultat", "Durée (s)", "Facilité (1 à 7)", "Clics", "Sans effet", "Saisies refusées", "Écrans hors chemin"],
        ...all.flatMap((session) => session.runs.filter((run) => run.started).map((run) => [
          session.participant, session.version_label, run.title, RESULTS.find((item) => item.id === run.result)?.label ?? "", Math.round((run.duration ?? 0) / 1000), run.ease ?? "",
          run.clicks, run.misses, run.errors, [...new Set(run.detours)].map((id) => session.screens[id] ?? id).join(", "),
        ])),
        [],
        ["Participant", "Moment (s)", "Écran", "Type de note", "Note"],
        ...all.flatMap((session) => session.notes.map((note) => [session.participant, Math.round(note.t / 1000), session.screens[note.screen ?? ""] ?? "", NOTES.find((item) => item.id === note.kind)?.label ?? "", note.text])),
      ]);
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-ink-muted">{plural(data.sessions, "séance", "séances")} : {data.participants.join(", ")}{data.versions.length > 1 && ` · versions testées : ${data.versions.join(", ")}`}</p>
        <button type="button" className="btn-secondary btn-sm" onClick={() => void exportResults()}><Download className="h-4 w-4" aria-hidden />Exporter en tableur (.csv)</button>
      </div>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-[13px] text-ink-muted">
            <tr>{["Tâche", "Seul", "Avec aide", "Échec", "Temps médian", "Facilité", "Hors chemin"].map((title) => <th key={title} scope="col" className="px-4 py-3 font-medium">{title}</th>)}</tr>
          </thead>
          <tbody>
            {data.tasks.map((task) => (
              <tr key={task.id} className="border-t border-line">
                <th scope="row" className="px-4 py-3 font-medium text-ink">{task.title}<span className="block text-xs font-normal text-ink-subtle">{plural(task.count, "passage", "passages")}</span></th>
                <td className="px-4 py-3">{task.success}</td><td className="px-4 py-3">{task.help}</td>
                <td className={`px-4 py-3 ${task.fail ? "font-bold text-danger-text" : ""}`}>{task.fail}</td>
                <td className="whitespace-nowrap px-4 py-3">{duration(task.time)}</td>
                <td className="whitespace-nowrap px-4 py-3">{task.ease ? `${task.ease.toLocaleString("fr-FR")} / 7` : "–"}</td>
                <td className="px-4 py-3">{task.detoured} sur {task.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-[17px] font-bold text-ink">Où ça coince</h2>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="flex flex-col gap-2">
            {data.screens.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === screen?.id} onClick={() => setSelected(item.id)}
                className={`flex flex-col gap-1 rounded-lg border p-3 text-left ${item.id === screen?.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-3"}`}>
                <span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium text-ink">{item.name}</span><span className={`chip ${LEVELS[item.level].chip}`}>{LEVELS[item.level].label}</span></span>
                <span className="text-[13px] text-ink-muted">{item.reasons.length ? item.reasons.join(" · ") : `Vu par ${item.visitors}, ${duration(item.time)} en général`}</span>
              </button>
            ))}
          </div>
          {screen && (
            <div className="card flex min-w-0 flex-col gap-3 p-4">
              <h3 className="font-bold text-ink">{screen.name}</h3>
              <p className="text-[13px] text-ink-muted">Vu par {plural(screen.visitors, "participant", "participants")} · {duration(screen.time)} en général · {plural(screen.clicks.length, "clic", "clics")}, dont {screen.misses} sans effet</p>
              {screen.notes.map((note) => {
                const kind = NOTES.find((item) => item.id === note.kind);
                return <p key={note.id} className="text-sm text-ink"><span className={`chip mr-1.5 ${kind?.chip}`}>{kind?.label}</span>{note.text} <span className="text-ink-subtle">{note.participant}</span></p>;
              })}
              {model && <div className="max-h-[640px] overflow-y-auto rounded-lg bg-surface-3 p-3"><ScreenPreview model={model} screen={screen.id} device={test.device} clicks={screen.clicks} /></div>}
              {screen.clicks.length > 0 && <ClickLegend />}
              {screen.clicks.length > 0 && data.versions.length > 1 && <p className="hint">Les clics viennent de plusieurs versions : leur place peut avoir changé.</p>}
            </div>
          )}
        </div>
      </section>

      {data.quotes.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[17px] font-bold text-ink">Verbatims</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {data.quotes.map((quote) => (
              <blockquote key={quote.id} className="card p-4 text-sm text-ink">« {quote.text} »<footer className="mt-1.5 text-[13px] text-ink-subtle">{quote.participant}{quote.screen_name && ` · ${quote.screen_name}`}</footer></blockquote>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
