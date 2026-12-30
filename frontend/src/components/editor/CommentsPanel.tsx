import { useState, type ReactNode } from "react";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import type { ReviewComment } from "../../lib/types";
import type { Model } from "../../player/types";
import { ScreenPreview } from "../tests/common";
import { FileDrop } from "../ui";

/** Les commentaires reçus sur le prototype partagé, écran par écran, chacun à sa place. */
export function CommentsPanel({ model, comments, back, busy, onFiles, onShare, onOpen, onChange }: {
  model: Model;
  comments: ReviewComment[];
  back: ReactNode;
  busy: boolean;
  onFiles: (files: File[]) => void;
  onShare: () => void;
  onOpen: (screen: string) => void;
  onChange: (comment: ReviewComment, change: { done?: boolean; removed?: boolean }) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const order = new Map(model.screens.map((screen, index) => [screen.id, index]));
  const groups = new Map<string, ReviewComment[]>();
  for (const item of comments) groups.set(item.screen, [...(groups.get(item.screen) ?? []), item]);
  // The screens with something left to handle first, then in the order of the prototype.
  const left = (id: string) => groups.get(id)!.filter((item) => !item.done).length;
  const screens = [...groups.keys()].sort((a, b) => Number(!left(a)) - Number(!left(b)) || (order.get(a) ?? 1e6) - (order.get(b) ?? 1e6));
  const drop = <FileDrop compact={comments.length > 0} multiple accept=".json,application/json" busy={busy} label="Déposez ici les fichiers de commentaires reçus" onFiles={onFiles} />;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[980px] flex-col gap-4 px-4 py-4 sm:px-7">
        <div className="flex">{back}</div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="flex-1 text-lg font-bold text-ink">Commentaires</h1>
          <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={onShare}>Partager pour avis</button>
        </div>
        {drop}
        {screens.map((id) => {
          const own = groups.get(id)!;
          const known = order.has(id);
          return (
            <section key={id} className="card grid gap-5 p-5 md:grid-cols-[minmax(0,1fr)_340px]" aria-label={own[0].screen_name}>
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex-1 text-[15px] font-bold text-ink">{known ? model.screens[order.get(id)!].name : own[0].screen_name}</h2>
                  {known && <button type="button" className="btn-ghost btn-sm" onClick={() => onOpen(id)}>Ouvrir l’écran</button>}
                </div>
                {own.map((item, index) => {
                  const key = `${item.file}:${item.id}`;
                  return (
                    <div key={key} className={`flex items-start gap-3 rounded-lg p-2 text-sm ${chosen === key ? "bg-surface-3" : ""}`} onMouseEnter={() => setChosen(key)} onMouseLeave={() => setChosen(null)}>
                      <Pin number={index + 1} done={Boolean(item.done)} />
                      <div className="min-w-0 flex-1">
                        <p className={`whitespace-pre-wrap break-words ${item.done ? "text-ink-subtle line-through" : "text-ink"}`}>{item.text}</p>
                        <p className="text-[13px] text-ink-subtle">{item.author}</p>
                      </div>
                      <button type="button" className="nn-icon-btn h-8 w-8" aria-label={item.done ? "À traiter de nouveau" : "Marquer comme traité"} title={item.done ? "À traiter de nouveau" : "Marquer comme traité"} onClick={() => onChange(item, { done: !item.done })}>
                        {item.done ? <RotateCcw className="h-4 w-4" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                      </button>
                      <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Supprimer ce commentaire" title="Supprimer" onClick={() => onChange(item, { removed: true })}>
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="max-h-[560px] overflow-y-auto rounded-lg bg-surface-3 p-4">
                {known ? (
                  <ScreenPreview model={model} screen={id}>
                    {own.map((item, index) => (
                      <span key={item.id} className="absolute -translate-y-full" style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, zIndex: chosen === `${item.file}:${item.id}` ? 2 : 1 }}>
                        <Pin number={index + 1} done={Boolean(item.done)} big={chosen === `${item.file}:${item.id}`} />
                      </span>
                    ))}
                  </ScreenPreview>
                ) : <p className="p-4 text-sm text-ink-muted">Cet écran n’existe plus dans le prototype.</p>}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}

function Pin({ number, done, big = false }: { number: number; done: boolean; big?: boolean }) {
  return (
    <span aria-hidden className={`inline-flex h-7 w-7 shrink-0 origin-bottom-left items-center justify-center rounded-[50%_50%_50%_4px] border-2 border-[#FFFFFF] text-[13px] font-semibold text-[#FFFFFF] shadow transition-transform ${big ? "scale-125" : ""}`}
      style={{ background: done ? "#667085" : "#0A1A8F" }}>
      {number}
    </span>
  );
}
