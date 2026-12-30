import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, History, Loader2, Sparkles, Undo2, X } from "lucide-react";
import type { PNode } from "../../player/types";
import { plural } from "../../lib/files";
import type { ChatEntry } from "../../lib/types";
import { AiStatus } from "../AiStatus";
import { nodeLabel } from "./describe";

const SUGGESTIONS_SCREEN = [
  "Rends cet écran interactif d’après la maquette",
  "Génère 12 éléments de données réalistes pour cet écran",
  "Remplis la liste avec les données",
];
const SUGGESTIONS_SELECTION = ["est obligatoire", "ouvre le détail de l’élément cliqué", "revient à l’écran précédent"];

/**
 * Demander une modification à l'IA : une ligne sous l'écran. Elle porte sur l'élément choisi, sinon
 * sur l'écran entier. Les échanges s'ouvrent au-dessus ; chaque changement s'annule.
 */
export function ChatDock({ history, selection, onClearSelection, onSend, onUndo, busy, failure, llmReady, onSettings }: {
  history: ChatEntry[];
  selection: PNode | null;
  onClearSelection: () => void;
  onSend: (message: string) => Promise<boolean>;
  onUndo: (entry: ChatEntry) => void;
  busy: boolean;
  /** Pourquoi la dernière demande n'a pas abouti. */
  failure: string | null;
  llmReady: boolean;
  onSettings: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [history.length, busy, failure, open]);

  useEffect(() => {
    if (failure) setOpen(true);
  }, [failure]);

  const send = async () => {
    const message = draft.trim();
    if (!message || busy) return;
    setOpen(true);
    if (await onSend(message)) setDraft("");
  };

  if (!llmReady) {
    return (
      <div className="flex justify-center border-t border-line bg-surface px-4 py-2">
        <button type="button" className="btn-ghost btn-sm" onClick={onSettings}>
          <Sparkles className="h-4 w-4" aria-hidden />
          Connecter une IA pour lui demander des modifications
        </button>
      </div>
    );
  }

  const suggestions = selection ? SUGGESTIONS_SELECTION.map((end) => `« ${nodeLabel(selection)} » ${end}`) : SUGGESTIONS_SCREEN;
  return (
    <section className="relative flex justify-center border-t border-line bg-surface px-4 py-3" aria-label="Demander à l’IA">
      {open && (
        <div className="absolute bottom-full left-1/2 z-20 mb-2 flex max-h-[min(420px,50vh)] w-[min(640px,calc(100%-32px))] -translate-x-1/2 flex-col rounded-xl border border-line bg-surface shadow-lg">
          <div className="flex items-center border-b border-line py-1 pl-4 pr-1">
            <p className="flex-1 text-sm font-bold text-ink">Demandes à l’IA</p>
            <button type="button" className="nn-icon-btn" aria-label="Replier les demandes" title="Replier" onClick={() => setOpen(false)}><ChevronDown className="h-4 w-4" aria-hidden /></button>
          </div>
          <div ref={list} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4" aria-live="polite">
            {history.length === 0 && !busy && suggestions.map((suggestion) => (
              <button key={suggestion} type="button" className="self-start rounded-full border border-line px-3 py-1.5 text-left text-[13px] text-ink-body hover:border-line-strong hover:bg-surface-3"
                onClick={() => {
                  setDraft(suggestion);
                  field.current?.focus();
                }}>
                {suggestion}
              </button>
            ))}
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
              <div className="self-stretch rounded-xl border border-line bg-surface-2 px-3 py-2" aria-live="off">
                <AiStatus place="chat" />
              </div>
            )}
            {failure && !busy && <p role="alert" className="self-stretch rounded-xl border border-line bg-surface-2 px-3 py-2 text-[13px] leading-normal text-danger-text">{failure}</p>}
          </div>
        </div>
      )}
      <form className="flex w-full max-w-[640px] items-center gap-2 rounded-xl border border-line-strong bg-surface py-1 pl-3 pr-1 focus-within:border-accent focus-within:ring-2 focus-within:ring-navy-soft"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}>
        {selection && (
          <span className="chip chip-accent min-w-0 max-w-[45%] shrink-0">
            <span className="truncate">{nodeLabel(selection)}</span>
            <button type="button" aria-label="Porter sur l’écran entier" title="Porter sur l’écran entier" className="-mr-1 rounded-full p-0.5 hover:bg-surface" onClick={onClearSelection}><X className="h-3 w-3" aria-hidden /></button>
          </span>
        )}
        <textarea ref={field} rows={1} aria-label="Demander une modification à l’IA" value={draft} placeholder={selection ? "Que doit-il faire ?" : "Demander une modification à l’IA…"}
          className="max-h-24 min-h-[36px] min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-ink outline-none placeholder:text-ink-subtle"
          onFocus={() => !history.length && setOpen(true)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            void send();
          }} />
        {(history.length > 0 || busy || failure) && !open && (
          <button type="button" className="nn-icon-btn" aria-label="Demandes précédentes" title="Demandes précédentes" onClick={() => setOpen(true)}><History className="h-4 w-4" aria-hidden /></button>
        )}
        <button type="submit" className="btn-primary h-9 min-h-0 w-9 shrink-0 px-0" aria-label="Envoyer" disabled={busy || !draft.trim()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUp className="h-4 w-4" aria-hidden />}
        </button>
      </form>
    </section>
  );
}
