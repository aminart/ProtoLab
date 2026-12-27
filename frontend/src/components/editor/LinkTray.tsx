import { useEffect } from "react";
import { ArrowLeft, SquarePlus, X } from "lucide-react";
import type { Model, Screen } from "../../player/types";
import { Thumbnail } from "./ScreenBoard";

/**
 * Où mène l'élément : les autres écrans en miniature. On y lâche la flèche tirée de l'élément, ou on
 * en choisit un d'un clic. `data-link-screen` est lu par la flèche (CanvasLayer).
 */
export function LinkTray({ model, screen, label, target, over, onPick, onClose }: {
  model: Model;
  screen: Screen;
  /** The element, as named to the user. */
  label: string;
  /** Where it leads now. */
  target: string | null;
  /** Under the arrow. */
  over: string | null;
  /** A screen, « back » or « new ». */
  onPick: (target: string) => void;
  onClose: () => void;
}) {
  // The screens planned from this one first.
  const planned = new Set(screen.links.filter((link) => link.source !== "global").map((link) => link.target));
  const screens = model.screens.filter((item) => item.id !== screen.id).sort((a, b) => Number(planned.has(b.id)) - Number(planned.has(a.id)));
  const tile = (id: string) => `flex w-[116px] shrink-0 flex-col gap-1.5 rounded-lg border p-1.5 text-left text-[12px] text-ink-body ${over === id ? "border-accent bg-accent-soft ring-2 ring-accent" : target === id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent"}`;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <section aria-label={`Relier « ${label} »`} className="absolute inset-x-0 bottom-0 z-20 border-t border-line bg-surface shadow-[0_-8px_24px_rgba(16,24,40,.12)]">
      <div className="flex items-center gap-2 px-4 pt-2">
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">Relier « {label} » à…</h2>
        <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Fermer" title="Fermer" onClick={onClose}><X className="h-4 w-4" aria-hidden /></button>
      </div>
      <div data-link-scroll className="flex gap-2 overflow-x-auto px-4 pb-3 pt-1">
        <button type="button" data-link-screen="new" className={tile("new")} onClick={() => onPick("new")}>
          <span className="flex h-[84px] items-center justify-center rounded bg-surface-2 text-ink-subtle"><SquarePlus className="h-5 w-5" aria-hidden /></span>
          Nouvel écran
        </button>
        <button type="button" data-link-screen="back" aria-pressed={target === "back"} className={tile("back")} onClick={() => onPick("back")}>
          <span className="flex h-[84px] items-center justify-center rounded bg-surface-2 text-ink-subtle"><ArrowLeft className="h-5 w-5" aria-hidden /></span>
          Écran précédent
        </button>
        {screens.map((item) => (
          <div key={item.id} data-link-screen={item.id} className={`relative ${tile(item.id)}`}>
            <div className="h-[84px] overflow-hidden rounded bg-[#FFFFFF]"><Thumbnail model={model} screen={item} width={102} maxHeight={84} /></div>
            {/* The button covers the whole tile: the miniature has buttons of its own, which cannot be inside one. */}
            <button type="button" aria-pressed={target === item.id} className="text-left after:absolute after:inset-0 after:rounded-lg" onClick={() => onPick(item.id)}>
              <span className="line-clamp-2 break-words" title={item.name}>{item.name}</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
