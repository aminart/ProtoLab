import { useEffect, useRef, useState } from "react";
import { Check, Redo2, Undo2, Workflow } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { AutowireView } from "../../lib/types";
import { PrototypeSettings } from "./PrototypeSettings";

export type StepId = "import" | "tree" | "components" | "data" | "interactions" | "test";
export interface StepInfo {
  id: StepId;
  label: string;
  done: boolean;
  /** Things to fix at this step. */
  todo: number;
}

/**
 * Le parcours de construction : Importer → Arbre → Composants → Interactions → Tester, chaque étape
 * avec ce qui reste à faire ; à droite, le câblage automatique par l'arbre et Annuler / Rétablir
 * pour tout le projet.
 */
export function StepsBar({ projectId, steps, current, onStep, onTodo, history, onUndo, onRedo, onChanged }: {
  projectId: string;
  steps: StepInfo[];
  current: StepId;
  onStep: (step: StepId) => void;
  onTodo: (step: StepId) => void;
  history: { undo: string[]; redo: string[] };
  onUndo: () => void;
  onRedo: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [wiring, setWiring] = useState<AutowireView | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api.autowire(projectId).then(setWiring).catch(() => setWiring(null));
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, projectId]);

  const rule = async (key: "children" | "back" | "next", value: boolean) => {
    setWiring(await api.setAutowire(projectId, { [key]: value }));
    await onChanged();
  };
  const rules: { key: "children" | "back" | "next"; label: string; hint: string }[] = [
    { key: "children", label: "Un bouton au nom d’une carte enfant y mène", hint: "« Nouvelle demande » → la carte Nouvelle demande" },
    { key: "back", label: "Retour, Annuler, Fermer reviennent en arrière", hint: "à la carte parente, ou ferment la modale" },
    { key: "next", label: "Valider, Envoyer, Enregistrer avancent", hint: "à la première carte enfant, sinon à la carte suivante" },
  ];

  return (
    <nav className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-line bg-surface-2 px-3 py-1.5" aria-label="Parcours de construction">
      {steps.map((step, index) => {
        const on = current === step.id;
        return (
          <div key={step.id} className="flex items-center">
            {index > 0 && <span className="mx-1 hidden h-px w-4 bg-line-strong sm:block" aria-hidden />}
            <button
              type="button"
              aria-current={on ? "step" : undefined}
              onClick={() => onStep(step.id)}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 text-sm font-medium ${on ? "bg-accent-soft text-accent-ink" : "text-ink-muted hover:bg-surface-3 hover:text-ink"}`}
            >
              <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${step.done && !step.todo ? "bg-success text-white" : on ? "bg-navy text-white" : "bg-surface-3 text-ink-muted"}`}>
                {step.done && !step.todo ? <Check className="h-3 w-3" aria-hidden /> : index + 1}
              </span>
              {step.label}
            </button>
            {step.todo > 0 && (
              <button type="button" className="chip chip-warning -ml-1 px-1.5 py-0 text-[11px]" onClick={() => onTodo(step.id)} title="Voir ce qu’il reste à faire">
                {step.todo}
              </button>
            )}
          </div>
        );
      })}
      <div className="ml-auto flex items-center gap-1">
        <PrototypeSettings projectId={projectId} onChanged={onChanged} />
        <div className="relative" ref={box}>
          <button type="button" className="btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Workflow className="h-4 w-4" aria-hidden />
            Câblage auto
          </button>
          {open && (
            <div className="absolute right-0 top-10 z-30 w-[340px] rounded-xl border border-line bg-surface p-4 shadow-lg">
              <p className="text-sm font-bold text-ink">Câblé par l’arbre {wiring && <span className="font-normal text-ink-muted">· {plural(wiring.total, "lien", "liens")}</span>}</p>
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
          )}
        </div>
        <button type="button" className="nn-icon-btn" disabled={!history.undo.length} onClick={onUndo} title={history.undo.length ? `Annuler : ${history.undo[0]} (Ctrl+Z)` : "Rien à annuler"} aria-label={history.undo.length ? `Annuler : ${history.undo[0]}` : "Rien à annuler"}>
          <Undo2 className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className="nn-icon-btn" disabled={!history.redo.length} onClick={onRedo} title={history.redo.length ? `Rétablir : ${history.redo[0]} (Ctrl+Maj+Z)` : "Rien à rétablir"} aria-label={history.redo.length ? `Rétablir : ${history.redo[0]}` : "Rien à rétablir"}>
          <Redo2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </nav>
  );
}
