import { type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Undo2, X } from "lucide-react";
import type { PNode } from "../../player/types";
import { plural } from "../../lib/files";
import type { ChatEntry } from "../../lib/types";
import { nodeKind, nodeLabel } from "./describe";

const SUGGESTIONS_SCREEN = [
  "Rends cet écran interactif d’après la maquette",
  "Génère 12 éléments de données réalistes pour cet écran",
  "Remplis la liste avec les données",
];
const SUGGESTIONS_SELECTION = ["est relié à l’écran…", "est obligatoire", "ouvre le détail de l’élément cliqué", "revient à l’écran précédent"];

export function ChatPanel({ history, selection, selectionTools, onClearSelection, onSend, onUndo, busy, llmReady, onSettings, hasScreen }: {
  history: ChatEntry[];
  selection: PNode | null;
  /** Shown under the selection: the menu that links to a screen. */
  selectionTools?: ReactNode;
  onClearSelection: () => void;
  onSend: (message: string) => Promise<boolean>;
  onUndo: (entry: ChatEntry) => void;
  busy: boolean;
  llmReady: boolean;
  onSettings: () => void;
  hasScreen: boolean;
}) {
  const [draft, setDraft] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [history.length, busy]);

  const send = async (text = draft) => {
    const message = text.trim();
    if (!message || busy) return;
    if (await onSend(message)) setDraft("");
  };

  const suggestions = selection ? SUGGESTIONS_SELECTION.map((end) => `« ${nodeLabel(selection)} » ${end}`) : SUGGESTIONS_SCREEN;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={list} className="flex min-h-[240px] flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {history.length === 0 && !busy && (
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-normal text-ink-muted">
              Décrivez ce que doit faire l’écran, ou cliquez un élément de l’aperçu puis dites ce qu’il fait. Chaque changement s’affiche ici et peut être annulé.
            </p>
            {hasScreen && (
              <div className="flex flex-col items-start gap-2">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="rounded-full border border-line px-3 py-1.5 text-left text-[13px] text-ink-body hover:border-line-strong hover:bg-surface-3"
                    onClick={() => {
                      setDraft(suggestion.endsWith("…") ? suggestion.slice(0, -1) : suggestion);
                      field.current?.focus();
                    }}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {history.map((entry) => (
          <div key={entry.id} className="flex flex-col gap-2">
            <div className="max-w-[92%] self-end rounded-xl rounded-br-sm bg-primary px-3 py-2 text-[13px] leading-normal text-white">{entry.message}</div>
            <div className={`max-w-[92%] self-start rounded-xl rounded-bl-sm border border-line bg-surface-2 px-3 py-2 text-[13px] leading-normal text-ink-body ${entry.undone ? "opacity-60" : ""}`}>
              <p>{entry.reply}</p>
              {entry.changes.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1.5">
                  {entry.changes.map((change, index) => (
                    <li key={index} className={`rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs ${entry.undone ? "line-through" : ""}`}>
                      {change.label}
                    </li>
                  ))}
                </ul>
              )}
              {entry.dropped.length > 0 && <p className="mt-2 text-xs text-ink-subtle">{plural(entry.dropped.length, "proposition écartée", "propositions écartées")} : élément ou écran inconnu.</p>}
              {entry.changes.length > 0 && (
                <div className="mt-2">
                  {entry.undone ? (
                    <span className="text-xs text-ink-subtle">Annulé</span>
                  ) : (
                    <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline" onClick={() => onUndo(entry)}>
                      <Undo2 className="h-3.5 w-3.5" aria-hidden />
                      Annuler
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 self-start rounded-xl border border-line bg-surface-2 px-3 py-2 text-[13px] text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Le modèle prépare les changements…
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-line p-3">
        {!llmReady && (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-text">
            Le chat a besoin du modèle IA ; le menu « Relier à » marche sans.{" "}
            <button type="button" className="font-medium underline" onClick={onSettings}>
              Configurer la connexion
            </button>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-subtle">Porte sur :</span>
          {selection ? (
            <span className="chip chip-accent">
              {nodeKind(selection)} « {nodeLabel(selection)} »
              <button type="button" aria-label="Désélectionner" className="-mr-1 rounded-full p-0.5 hover:bg-surface" onClick={onClearSelection}>
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ) : (
            <span className="chip">l’écran entier</span>
          )}
        </div>
        {selection && selectionTools}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Décrire un changement
          </label>
          <textarea
            id="chat-input"
            ref={field}
            rows={2}
            className="input-area min-h-[44px] flex-1 resize-none leading-snug"
            placeholder={selection ? `Que fait « ${nodeLabel(selection)} » ?` : "Décrivez un changement…"}
            value={draft}
            disabled={!llmReady || !hasScreen}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
          />
          <button type="button" className="btn-primary h-11 w-11 shrink-0 px-0" aria-label="Envoyer" disabled={busy || !draft.trim() || !llmReady} onClick={() => send()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUp className="h-4 w-4" aria-hidden />}
          </button>
        </div>
        <p className="text-[11px] text-ink-subtle">Entrée pour envoyer · Maj + Entrée pour aller à la ligne</p>
      </div>
    </div>
  );
}
