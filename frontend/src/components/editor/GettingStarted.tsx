import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";

export interface Step {
  id: string;
  title: string;
  hint: string;
  done: boolean;
  optional?: boolean;
  action?: { label: string; run: () => void };
}

const key = (projectId: string) => `protolab:v1:onboarding:${projectId}`;

function readHidden(projectId: string): boolean {
  try {
    return window.localStorage.getItem(key(projectId)) === "hidden";
  } catch {
    return false;
  }
}

/** Démarrage guidé : les étapes d'un prototype prêt à tester, cochées au fur et à mesure. */
export function GettingStarted({ projectId, steps }: { projectId: string; steps: Step[] }) {
  const [hidden, setHidden] = useState(() => readHidden(projectId));
  const [open, setOpen] = useState(true);
  const done = steps.filter((step) => step.done).length;
  if (hidden || done === steps.length) return null;
  const next = steps.find((step) => !step.done && !step.optional) ?? steps.find((step) => !step.done);
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-3" aria-label="Démarrage">
      <div className="flex items-center gap-2">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <span className="text-[13px] font-bold text-ink">Démarrage</span>
          <span className="text-xs text-ink-subtle">
            {done} / {steps.length}
          </span>
          <ChevronDown className={`ml-auto h-3.5 w-3.5 text-ink-subtle transition ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
        <button
          type="button"
          className="nn-icon-btn h-6 w-6"
          aria-label="Masquer le démarrage"
          onClick={() => {
            setHidden(true);
            try {
              window.localStorage.setItem(key(projectId), "hidden");
            } catch {
              /* stockage indisponible : masqué pour cette visite seulement */
            }
          }}
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        <div className="h-full rounded-full bg-accent" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      {open && (
        <ol className="mt-3 flex flex-col gap-2">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2 text-[13px]">
              <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${step.done ? "bg-success-soft text-success-text" : "border border-line-strong"}`}>
                {step.done && <Check className="h-3 w-3" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block ${step.done ? "text-ink-muted line-through" : "font-medium text-ink"}`}>
                  {step.title}
                  {step.optional && <span className="font-normal text-ink-subtle"> · facultatif</span>}
                </span>
                {!step.done && step === next && <span className="block text-xs leading-snug text-ink-muted">{step.hint}</span>}
                {!step.done && step === next && step.action && (
                  <button type="button" className="mt-1 text-xs font-medium text-accent hover:underline" onClick={step.action.run}>
                    {step.action.label}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
