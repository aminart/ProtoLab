import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Code2, Download, Ellipsis, Loader2, Redo2, Settings2, Undo2, Workflow } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ViewId } from "../../lib/route";
import type { AutowireView } from "../../lib/types";
import { PrototypeSettings } from "./PrototypeSettings";

export interface ViewInfo {
  id: ViewId;
  label: string;
  /** Things to fix in this view. */
  todo: number;
}

/**
 * Les vues de l'éditeur (Écrans, Arbre, Composants), chacune avec ce qui reste à faire, dans l'ordre
 * que l'on veut ; à droite, Annuler / Rétablir et le menu des actions rares, pour tout le projet.
 */
export function ViewsBar({ projectId, views, current, onView, onTodo, history, onUndo, onRedo, onChanged, onExport, exporting }: {
  projectId: string;
  views: ViewInfo[];
  current: ViewId;
  onView: (view: ViewId) => void;
  onTodo: (view: ViewId) => void;
  history: { undo: string[]; redo: string[] };
  onUndo: () => void;
  onRedo: () => void;
  onChanged: () => Promise<void> | void;
  onExport: (what: "html" | "react") => void;
  exporting: boolean;
}) {
  return (
    <nav className="flex flex-wrap items-center gap-1 border-b border-line bg-surface-2 px-3 py-1.5" aria-label="Vues de l’éditeur">
      {views.map((view) => {
        const on = current === view.id;
        return (
          <div key={view.id} className="flex items-center">
            <button
              type="button"
              aria-current={on ? "page" : undefined}
              onClick={() => onView(view.id)}
              className={`inline-flex min-h-[38px] items-center rounded-lg px-3 text-sm font-medium ${on ? "bg-accent-soft text-accent-ink" : "text-ink-muted hover:bg-surface-3 hover:text-ink"}`}
            >
              {view.label}
            </button>
            {view.todo > 0 && (
              <button type="button" className="chip chip-warning -ml-1 min-h-[24px] min-w-[24px] justify-center px-1.5 py-0 text-xs" onClick={() => onTodo(view.id)} title="Voir ce qu’il reste à faire" aria-label={`${view.label} : ${plural(view.todo, "point à voir", "points à voir")}`}>
                {view.todo}
              </button>
            )}
          </div>
        );
      })}
      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="nn-icon-btn" disabled={!history.undo.length} onClick={onUndo} title={history.undo.length ? `Annuler : ${history.undo[0]} (Ctrl+Z)` : "Rien à annuler"} aria-label={history.undo.length ? `Annuler : ${history.undo[0]}` : "Rien à annuler"}>
          <Undo2 className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className="nn-icon-btn" disabled={!history.redo.length} onClick={onRedo} title={history.redo.length ? `Rétablir : ${history.redo[0]} (Ctrl+Maj+Z)` : "Rien à rétablir"} aria-label={history.redo.length ? `Rétablir : ${history.redo[0]}` : "Rien à rétablir"}>
          <Redo2 className="h-4 w-4" aria-hidden />
        </button>
        <MoreMenu projectId={projectId} onChanged={onChanged} onExport={onExport} exporting={exporting} />
      </div>
    </nav>
  );
}

/** Le menu « … » : réglages du prototype, liens automatiques, exports. */
function MoreMenu({ projectId, onChanged, onExport, exporting }: { projectId: string; onChanged: () => Promise<void> | void; onExport: (what: "html" | "react") => void; exporting: boolean }) {
  const [open, setOpen] = useState<"menu" | "settings" | "wiring" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(null);
      button.current?.focus();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  const entry = "flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-ink-body hover:bg-surface-3";
  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" className="nn-icon-btn" aria-expanded={open !== null} aria-label="Autres actions" title="Réglages, liens automatiques, export" onClick={() => setOpen(open ? null : "menu")}>
        {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Ellipsis className="h-4 w-4" aria-hidden />}
      </button>
      {open === "menu" && (
        <div className="absolute right-0 top-10 z-30 w-[260px] rounded-xl border border-line bg-surface p-1.5 shadow-lg">
          <button type="button" className={entry} onClick={() => setOpen("settings")}><Settings2 className="h-4 w-4 text-ink-subtle" aria-hidden />Réglages du prototype</button>
          <button type="button" className={entry} onClick={() => setOpen("wiring")}><Workflow className="h-4 w-4 text-ink-subtle" aria-hidden />Liens automatiques</button>
          <button type="button" className={entry} disabled={exporting} onClick={() => { setOpen(null); onExport("html"); }}><Download className="h-4 w-4 text-ink-subtle" aria-hidden />Exporter en HTML</button>
          <button type="button" className={entry} disabled={exporting} onClick={() => { setOpen(null); onExport("react"); }}><Code2 className="h-4 w-4 text-ink-subtle" aria-hidden />Exporter le projet React</button>
        </div>
      )}
      {(open === "settings" || open === "wiring") && (
        <div className={`absolute right-0 top-10 z-30 flex max-h-[75vh] max-w-[calc(100vw-24px)] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-lg ${open === "settings" ? "w-[420px]" : "w-[340px]"}`}>
          <button type="button" className="inline-flex items-center gap-1 self-start text-[13px] font-medium text-accent hover:underline" onClick={() => setOpen("menu")}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Autres actions
          </button>
          {open === "settings" ? <PrototypeSettings projectId={projectId} onChanged={onChanged} /> : <Autowire projectId={projectId} onChanged={onChanged} />}
        </div>
      )}
    </div>
  );
}

function Autowire({ projectId, onChanged }: { projectId: string; onChanged: () => Promise<void> | void }) {
  const [wiring, setWiring] = useState<AutowireView | null>(null);

  useEffect(() => {
    api.autowire(projectId).then(setWiring).catch(() => setWiring(null));
  }, [projectId]);

  const rule = async (key: "children" | "back" | "next", value: boolean) => {
    setWiring(await api.setAutowire(projectId, { [key]: value }));
    await onChanged();
  };
  const rules: { key: "children" | "back" | "next"; label: string; hint: string }[] = [
    { key: "children", label: "Un bouton au nom d’une carte enfant y est relié", hint: "« Nouvelle demande » → la carte Nouvelle demande" },
    { key: "back", label: "Retour, Annuler, Fermer reviennent en arrière", hint: "à la carte parente, ou ferment la modale" },
    { key: "next", label: "Valider, Envoyer, Enregistrer avancent", hint: "à la première carte enfant, sinon à la carte suivante" },
  ];
  return (
    <div>
      <p className="text-sm font-bold text-ink">Reliés par l’arbre {wiring && <span className="font-normal text-ink-muted">· {plural(wiring.total, "lien", "liens")}</span>}</p>
      <p className="hint mt-0.5">Les boutons sans lien Figma sont reliés d’après l’arbre. Un lien choisi à la main reste prioritaire.</p>
      <div className="mt-3 flex flex-col gap-3">
        {rules.map((item) => (
          <label key={item.key} className="flex cursor-pointer items-start gap-2.5 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={wiring?.rules[item.key] ?? true} disabled={!wiring} onChange={(event) => void rule(item.key, event.target.checked)} />
            <span>
              <span className="text-ink">{item.label}</span>
              {wiring && <span className="ml-1 text-ink-subtle">({wiring.counts[item.key] ?? 0})</span>}
              <span className="block text-[12px] text-ink-subtle">{item.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
