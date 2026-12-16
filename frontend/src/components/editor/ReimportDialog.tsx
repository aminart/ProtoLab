import { useEffect, useRef } from "react";
import { AlertTriangle, Minus, PenLine, Plus } from "lucide-react";
import type { ReimportDiff } from "../../lib/types";

/**
 * Avant d'appliquer un nouvel export Figma : ce qui change, ce qui est gardé, et les conflits entre
 * Figma et les retouches faites dans ProtoLab.
 */
export function ReimportDialog({ diff, keep, onKeep, onApply, onCancel, busy }: {
  diff: ReimportDiff;
  /** Conflict index → keep my change (true) or take Figma (false). */
  keep: Record<number, boolean>;
  onKeep: (index: number, value: boolean) => void;
  onApply: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const nothing = !diff.modified.length && !diff.added.length && !diff.removed.length && !diff.conflicts.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" role="dialog" aria-modal="true" aria-labelledby="reimport-title">
      <div className="card flex max-h-[88vh] w-full max-w-[640px] flex-col overflow-hidden shadow-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 id="reimport-title" className="text-[17px] font-bold text-ink">Ce que change ce réimport</h2>
          <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {diff.modified.length > 0 && <span className="chip chip-accent">{diff.modified.length} écran(s) modifié(s)</span>}
            {diff.added.length > 0 && <span className="chip chip-success">{diff.added.length} nouveau(x)</span>}
            {diff.removed.length > 0 && <span className="chip">{diff.removed.length} retiré(s)</span>}
            {diff.conflicts.length > 0 && <span className="chip chip-warning">{diff.conflicts.length} conflit(s)</span>}
            {diff.unchanged > 0 && <span className="chip">{diff.unchanged} inchangé(s)</span>}
          </p>
          <p className="hint mt-2">Rien n’est appliqué avant validation. Les liens, interactions et réglages des composants sont gardés.{diff.to_check > 0 && ` ${diff.to_check} interaction(s) portaient sur des éléments retirés.`}</p>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {nothing && <p className="text-sm text-ink-muted">Aucun changement par rapport aux maquettes actuelles.</p>}
          {diff.modified.map((item) => (
            <Change key={item.frame} icon={<PenLine className="h-3.5 w-3.5" aria-hidden />} tone="bg-accent-soft text-accent-ink" title={item.name} lines={item.lines} />
          ))}
          {diff.added.map((item) => (
            <Change key={item.frame} icon={<Plus className="h-3.5 w-3.5" aria-hidden />} tone="bg-success-soft text-success-text" title={item.name}
              lines={["Nouvel écran : il ira dans le tiroir de l’arbre", ...(item.suggestion ? [`Suggestion : ${item.suggestion}`] : [])]} />
          ))}
          {diff.removed.map((item) => (
            <Change key={item.frame} icon={<Minus className="h-3.5 w-3.5" aria-hidden />} tone="bg-surface-3 text-ink-muted" title={item.name}
              lines={[`Plus dans l’export : ${item.screen ? "sa carte garde sa place, sans maquette" : "retiré du prototype"}`, ...(item.interactions ? [`${item.interactions} interaction(s) perdue(s)`] : [])]} />
          ))}
          {diff.conflicts.map((conflict, index) => (
            <div key={index} className="flex flex-col gap-2 rounded-lg bg-warning-soft p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink"><AlertTriangle className="h-4 w-4 text-warning-text" aria-hidden />{conflict.component}{conflict.path ? ` · ${conflict.layer}` : ""} · {PROP_LABELS[conflict.prop] ?? conflict.prop}</p>
              <p className="text-[13px] text-ink-body">Retouché dans ProtoLab : <b>{conflict.mine}</b>. Figma passe de {conflict.before ?? "—"} à <b>{conflict.after ?? "—"}</b>.</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={keep[index] !== false ? "btn-primary btn-sm" : "btn-secondary btn-sm"} aria-pressed={keep[index] !== false} onClick={() => onKeep(index, true)}>Garder ma retouche ({conflict.mine})</button>
                <button type="button" className={keep[index] === false ? "btn-primary btn-sm" : "btn-secondary btn-sm"} aria-pressed={keep[index] === false} onClick={() => onKeep(index, false)}>Prendre Figma ({conflict.after ?? "—"})</button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">
          <button ref={cancel} type="button" className="btn-secondary btn-sm" onClick={onCancel}>Annuler le réimport</button>
          <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={onApply}>Appliquer les changements</button>
        </div>
      </div>
    </div>
  );
}

const PROP_LABELS: Record<string, string> = {
  backgroundColor: "Fond", color: "Couleur du texte", borderColor: "Bordure", borderWidth: "Épaisseur de bordure", borderRadius: "Arrondi",
  padding: "Marge interne", gap: "Espacement", fontSize: "Taille du texte", fontWeight: "Graisse", opacity: "Opacité", boxShadow: "Ombre",
};

function Change({ icon, tone, title, lines }: { icon: React.ReactNode; tone: string; title: string; lines: string[] }) {
  return (
    <div className="flex gap-3 rounded-lg border border-line p-3">
      <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${tone}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] text-ink-muted">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </div>
    </div>
  );
}
