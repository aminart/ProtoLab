import { useState } from "react";
import { CircleCheck, Info, Loader2, TriangleAlert, Wand2, X } from "lucide-react";
import type { Model } from "../../player/types";
import { AiStopped } from "../../lib/aiCalls";
import { api } from "../../lib/api";
import { captureScreens } from "../../lib/capture";
import type { Issue } from "./readiness";

/** La liste « Prêt pour un test ? », chaque point avec un bouton pour aller le corriger. */
export function ReadinessPanel({ issues, notes, onOpen, onClose }: { issues: Issue[]; /** What the tree still misses, without a place to go. */ notes: string[]; onOpen: (screen: string, node?: string) => void; onClose: () => void }) {
  const warnings = issues.filter((issue) => issue.level === "warning");
  return (
    <section className="flex max-w-[760px] flex-col gap-2 rounded-xl border border-line bg-surface p-4" aria-label="Prêt pour un test ?">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
        {warnings.length ? <TriangleAlert className="h-4 w-4 text-warning-text" aria-hidden /> : <CircleCheck className="h-4 w-4 text-success-text" aria-hidden />}
        {warnings.length ? `${warnings.length} point${warnings.length > 1 ? "s" : ""} à corriger avant le test` : "Prêt pour un test"}
        <Close onClose={onClose} />
      </h2>
      {notes.length > 0 && <p className="text-[13px] text-ink-muted">Dans le plan : {notes.join(", ")}.</p>}
      {!issues.length && <p className="text-[13px] text-ink-muted">Tous les écrans sont atteignables, chaque bouton fait quelque chose.</p>}
      <ul className="flex flex-col gap-1.5">
        {issues.map((issue, index) => (
          <li key={index} className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px]">
            {issue.level === "warning" ? <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink">{issue.title}</span>
              <span className="block text-ink-muted">{issue.detail}</span>
            </span>
            {issue.screen && (
              <button type="button" className="btn-ghost btn-sm shrink-0" onClick={() => onOpen(issue.screen!, issue.node)}>
                Corriger
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const Close = ({ onClose }: { onClose: () => void }) => (
  <button type="button" className="nn-icon-btn -my-1.5 ml-auto" aria-label="Fermer" title="Fermer" onClick={onClose}><X className="h-4 w-4" aria-hidden /></button>
);

const MESSAGE = "Rends cet écran interactif d’après la maquette : où mènent les boutons et les éléments cliquables, les règles des champs, les listes remplies par les données.";

/** « Tout rendre interactif » : le chat passe sur chaque écran, un par un ; chaque écran reste annulable. */
export function BatchPanel({ projectId, model, vision, llmReady, onDone, onOpen, onClose }: {
  projectId: string;
  model: Model;
  vision: boolean;
  llmReady: boolean;
  onDone: () => Promise<void>;
  onOpen: (screen: string) => void;
  onClose: () => void;
}) {
  const candidates = model.screens.filter((screen) => screen.root);
  const untouched = candidates.filter((screen) => !Object.values(screen.behaviors).some((value) => value && Object.keys(value).length));
  const [onlyNew, setOnlyNew] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [results, setResults] = useState<{ screen: string; name: string; changes: number; reply: string; error?: string }[]>([]);
  const targets = onlyNew ? untouched : candidates;

  const run = async () => {
    setResults([]);
    const done: typeof results = [];
    for (const [index, screen] of targets.entries()) {
      setProgress({ done: index, total: targets.length, current: screen.name });
      try {
        const image = vision ? (await captureScreens(model, [screen.id]))[screen.id] ?? null : null;
        const entry = await api.chat(projectId, screen.id, MESSAGE, null, image, "other");
        done.push({ screen: screen.id, name: screen.name, changes: entry.changes.length, reply: entry.reply });
      } catch (error) {
        // « Arrêter » ends the whole pass, not only this screen.
        if (error instanceof AiStopped) break;
        done.push({ screen: screen.id, name: screen.name, changes: 0, reply: "", error: (error as Error).message });
      }
      setResults([...done]);
    }
    setProgress(null);
    await onDone();
  };

  return (
    <section className="flex max-w-[760px] flex-col gap-3 rounded-xl border border-line bg-surface p-4" aria-label="Tout rendre interactif">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
        <Wand2 className="h-4 w-4 text-ia" aria-hidden />
        Tout rendre interactif
        <Close onClose={onClose} />
      </h2>
      <p className="text-[13px] text-ink-muted">
        Le modèle passe sur chaque écran comme si vous le lui demandiez sous l’écran. Chaque écran garde sa demande dans son historique : vous pouvez l’annuler écran par écran.
      </p>
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={onlyNew} onChange={(event) => setOnlyNew(event.target.checked)} disabled={progress !== null} />
        Seulement les écrans sans interactions ({untouched.length} sur {candidates.length})
      </label>
      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary btn-sm" disabled={!llmReady || progress !== null || !targets.length} onClick={run}>
          {progress ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
          {progress ? `${progress.done + 1} / ${progress.total} · ${progress.current}` : `Lancer sur ${targets.length} écran${targets.length > 1 ? "s" : ""}`}
        </button>
        {!llmReady && <span className="text-xs text-warning-text">Le modèle IA n’est pas configuré.</span>}
      </div>
      {results.length > 0 && (
        <ul className="flex flex-col gap-1 text-[13px]">
          {results.map((result) => (
            <li key={result.screen} className="flex items-start gap-2">
              <span className={`chip shrink-0 ${result.error ? "chip-danger" : result.changes ? "chip-success" : ""}`}>{result.error ? "Erreur" : `${result.changes} changement${result.changes > 1 ? "s" : ""}`}</span>
              <button type="button" className="min-w-0 flex-1 text-left text-ink-body hover:underline" onClick={() => onOpen(result.screen)}>
                <span className="font-medium text-ink">{result.name}</span> · {result.error ?? result.reply}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
