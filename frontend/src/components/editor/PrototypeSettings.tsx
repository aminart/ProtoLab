import { useEffect, useRef, useState } from "react";
import { Plus, Settings2, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import type { PrototypeSettingsView } from "../../lib/types";
import type { TransitionKind, Variable } from "../../player/types";
import { useToast } from "../Toasts";

const TRANSITIONS: [TransitionKind, string][] = [
  ["none", "Instantané"],
  ["fade", "Fondu"],
  ["slide", "Glissement"],
  ["smart", "Intelligente"],
];
const TRANSITION_HINTS: Record<TransitionKind, string> = {
  none: "L’écran change d’un coup.",
  fade: "Fondu enchaîné.",
  slide: "Le nouvel écran arrive de la droite ; « Retour » repart vers la droite.",
  smart: "Les calques de même nom glissent et changent de taille d’un écran à l’autre ; l’élément cliqué devient celui de l’écran suivant.",
};

type Draft = { name: string; label?: string; type: Variable["type"]; options: string; initial: string };
const toDraft = (variable: Variable): Draft => ({ name: variable.label || variable.name, type: variable.type, options: variable.options.join(", "), initial: String(variable.initial) });

/** Réglages du prototype : transition entre écrans, chargement après un clic, variables. */
export function PrototypeSettings({ projectId, onChanged }: { projectId: string; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PrototypeSettingsView | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api.prototypeSettings(projectId).then((loaded) => {
      setView(loaded);
      setDrafts(loaded.variables.map(toDraft));
    }).catch((error: Error) => toast("error", error.message));
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open, projectId, toast]);

  const save = async (change: Partial<PrototypeSettingsView["settings"]>) => {
    try {
      setView(await api.setPrototypeSettings(projectId, change));
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const saveVariables = async (next: Draft[]) => {
    try {
      const result = await api.setVariables(projectId, next.filter((item) => item.name.trim()).map((item) => ({
        name: item.name, label: item.name, type: item.type,
        options: item.options.split(",").map((option) => option.trim()).filter(Boolean),
        initial: item.type === "bool" ? item.initial === "true" : item.initial,
      })));
      setView(result);
      setDrafts(result.variables.map(toDraft));
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };
  const edit = (index: number, change: Partial<Draft>) => setDrafts(drafts.map((item, i) => (i === index ? { ...item, ...change } : item)));

  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Settings2 className="h-4 w-4" aria-hidden />
        Réglages
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 flex max-h-[75vh] w-[420px] flex-col gap-4 overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-lg">
          {!view ? <p className="hint">Chargement…</p> : (
            <>
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-bold text-ink">Transition entre écrans</h3>
                <div className="inline-flex h-9 self-start rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Transition">
                  {TRANSITIONS.map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={view.settings.transition === value} onClick={() => void save({ transition: value })}
                      className={`rounded-lg px-2.5 text-[13px] font-medium ${view.settings.transition === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="hint">{TRANSITION_HINTS[view.settings.transition]} Une transition Figma ou choisie sur un lien reste prioritaire.</p>
              </section>

              <section className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 className="text-sm font-bold text-ink">Chargement après un clic</h3>
                <label className="flex items-center gap-2 text-[13px] text-ink">
                  <input type="checkbox" checked={view.settings.loading} onChange={(event) => void save({ loading: event.target.checked })} />
                  Les boutons qui envoient ou avancent tournent un instant
                </label>
                {view.settings.loading && (
                  <label className="flex items-center gap-2 text-[13px] text-ink-muted">
                    Durée
                    <select className="input-area h-8 min-h-0 w-auto py-0 text-[13px]" value={view.settings.loading_ms} onChange={(event) => void save({ loading_ms: Number(event.target.value) })}>
                      {[400, 800, 1200, 2000].map((ms) => <option key={ms} value={ms}>{(ms / 1000).toLocaleString("fr-FR")} s</option>)}
                    </select>
                    <span className="hint">3 s dans le scénario « Chargement lent »</span>
                  </label>
                )}
                <p className="hint">Le bouton prend sa variante « Chargement » (onglet Composants) s’il en a une. Dans le scénario « Service en panne », l’écran passe ensuite à son état « erreur ».</p>
              </section>

              <section className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 className="text-sm font-bold text-ink">Variables</h3>
                <p className="hint">Connecté, rôle, panier… Un bouton les change (Propriétés › Changer une variable), un élément s’affiche selon elles (Visible). En test, on les change à la main.</p>
                {drafts.map((item, index) => (
                  <div key={index} className="flex flex-col gap-1.5 rounded-lg border border-line p-2.5">
                    <div className="flex gap-1.5">
                      <input className="input-area h-8 min-w-0 flex-1 py-0 text-[13px]" aria-label="Nom" placeholder="connecté" value={item.name} onChange={(event) => edit(index, { name: event.target.value })} />
                      <select className="input-area h-8 min-h-0 w-auto py-0 text-[13px]" aria-label="Type" value={item.type} onChange={(event) => edit(index, { type: event.target.value as Variable["type"], initial: event.target.value === "bool" ? "false" : event.target.value === "number" ? "0" : "" })}>
                        <option value="bool">oui / non</option>
                        <option value="choice">choix</option>
                        <option value="number">nombre</option>
                      </select>
                      <button type="button" className="nn-icon-btn h-8 w-8" aria-label={`Supprimer ${item.name}`} onClick={() => void saveVariables(drafts.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" aria-hidden /></button>
                    </div>
                    {item.type === "choice" && <input className="input-area h-8 py-0 text-[13px]" aria-label="Valeurs" placeholder="Demandeur, Manager" value={item.options} onChange={(event) => edit(index, { options: event.target.value })} />}
                    <label className="flex items-center gap-2 text-[12px] text-ink-muted">
                      Au départ
                      {item.type === "bool" ? (
                        <select className="input-area h-8 min-h-0 w-auto py-0 text-[13px]" value={item.initial} onChange={(event) => edit(index, { initial: event.target.value })}><option value="false">non</option><option value="true">oui</option></select>
                      ) : item.type === "choice" ? (
                        <select className="input-area h-8 min-h-0 w-auto py-0 text-[13px]" value={item.initial} onChange={(event) => edit(index, { initial: event.target.value })}>
                          {item.options.split(",").map((option) => option.trim()).filter(Boolean).map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      ) : (
                        <input type="number" className="input-area h-8 w-24 py-0 text-[13px]" value={item.initial} onChange={(event) => edit(index, { initial: event.target.value })} />
                      )}
                    </label>
                  </div>
                ))}
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setDrafts([...drafts, { name: "", type: "bool", options: "", initial: "false" }])}><Plus className="h-4 w-4" aria-hidden />Variable</button>
                  <button type="button" className="btn-soft btn-sm" onClick={() => void saveVariables(drafts)}>Enregistrer les variables</button>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
