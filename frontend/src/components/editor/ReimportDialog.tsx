import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { plural } from "../../lib/files";
import type { Refusals, ReimportChange, ReimportDiff } from "../../lib/types";

const KINDS: Record<ReimportChange["kind"], string> = {
  text: "Texte", look: "Apparence", layout: "Disposition", link: "Lien", visible: "Visibilité", added: "Ajout", removed: "Retrait", moved: "Déplacement",
  variant: "Variante", order: "Ordre", rest: "Ajustements",
};

/** What is ticked at first: everything Figma brings, except what the server advises against. */
function initial(diff: ReimportDiff): { left: Record<string, Set<string>>; whole: Set<string> } {
  return {
    left: Object.fromEntries(diff.modified.map((item) => [item.frame, new Set(item.changes.filter((change) => !change.accept).map((change) => change.id))])),
    whole: new Set(diff.removed.filter((item) => item.interactions > 0).map((item) => item.frame)),
  };
}

/**
 * Avant d'appliquer un nouvel export Figma : chaque changement est coché (repris de Figma) ou non
 * (l'écran garde ce qu'il a), écran par écran, et les conflits avec les retouches faites dans
 * ProtoLab se tranchent un à un.
 */
export function ReimportDialog({ diff, keep, onKeep, onApply, onCancel, busy }: {
  diff: ReimportDiff;
  /** Conflict index → keep my change (true) or take Figma (false). */
  keep: Record<number, boolean>;
  onKeep: (index: number, value: boolean) => void;
  onApply: (refused: Refusals) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [choice, setChoice] = useState(() => initial(diff));
  useEffect(() => {
    cancel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const nothing = !diff.modified.length && !diff.added.length && !diff.removed.length && !diff.conflicts.length;

  /** Every change of a screen refused (or the only one there is): the screen stays as it is. */
  const isWhole = (item: ReimportDiff["modified"][number]) => choice.whole.has(item.frame) || (item.changes.length > 0 && choice.left[item.frame].size === item.changes.length);
  const setLeft = (frame: string, ids: string[]) => setChoice((now) => {
    const whole = new Set(now.whole);
    whole.delete(frame);
    return { left: { ...now.left, [frame]: new Set(ids) }, whole };
  });
  const setWhole = (frame: string, value: boolean) => setChoice((now) => {
    const whole = new Set(now.whole);
    if (value) whole.add(frame);
    else whole.delete(frame);
    return { ...now, whole };
  });
  const takeAll = (item: ReimportDiff["modified"][number], take: boolean) => (item.changes.length ? setLeft(item.frame, take ? [] : item.changes.map((change) => change.id)) : setWhole(item.frame, !take));

  const refused = (): Refusals => {
    const out: Refusals = {};
    for (const item of diff.modified) {
      const left = item.changes.filter((change) => choice.left[item.frame].has(change.id));
      if (left.length) out[item.frame] = Object.fromEntries(left.map((change) => [change.id, change.print]));
      else if (choice.whole.has(item.frame)) out[item.frame] = "all";
    }
    for (const item of [...diff.added, ...diff.removed]) if (choice.whole.has(item.frame)) out[item.frame] = "all";
    return out;
  };
  const total = diff.modified.reduce((sum, item) => sum + Math.max(1, item.changes.length), 0) + diff.added.length + diff.removed.length;
  const leftOut = diff.modified.reduce((sum, item) => sum + (item.changes.length ? choice.left[item.frame].size : Number(choice.whole.has(item.frame))), 0)
    + [...diff.added, ...diff.removed].filter((item) => choice.whole.has(item.frame)).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" role="dialog" aria-modal="true" aria-labelledby="reimport-title">
      <div className="card flex max-h-[88vh] w-full max-w-[720px] flex-col overflow-hidden shadow-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 id="reimport-title" className="text-[17px] font-bold text-ink">Que reprendre de Figma ?</h2>
          <p className="hint mt-1">Coché : pris dans Figma. Décoché : l’écran garde ce qu’il a. Rien n’est appliqué avant validation ; vos liens et réglages sont gardés.{diff.unchanged > 0 && ` ${plural(diff.unchanged, "écran", "écrans")} sans changement.`}</p>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {nothing && <p className="text-sm text-ink-muted">Aucun changement par rapport aux maquettes actuelles.</p>}
          {diff.to_check > 0 && (
            <div className="rounded-lg bg-warning-soft p-3 text-[13px] text-ink-body">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink"><AlertTriangle className="h-4 w-4 text-warning-text" aria-hidden />{plural(diff.to_check, "interaction à refaire", "interactions à refaire")} si vous prenez tout</p>
              <p className="mt-1">Absents de la nouvelle maquette : {(diff.lost ?? []).map((item) => `« ${item.label} » (${item.screen})`).join(", ")}{diff.to_check > (diff.lost ?? []).length ? "…" : ""}</p>
            </div>
          )}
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
          {diff.modified.map((item) => (
            <section key={item.frame} className="rounded-lg border border-line p-3" aria-label={item.name}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 flex-1 text-sm font-semibold text-ink">{item.name}</h3>
                {Boolean(item.recreated) && <span className="chip chip-success">{plural(item.recreated!, "lien retrouvé", "liens retrouvés")}</span>}
                {isWhole(item) && <span className="chip">gardé tel quel</span>}
                <button type="button" className="text-[13px] font-medium text-accent" onClick={() => takeAll(item, true)}>Tout prendre</button>
                <button type="button" className="text-[13px] font-medium text-accent" onClick={() => takeAll(item, false)}>Ne rien prendre</button>
              </div>
              {!item.changes.length && <Choice checked={!choice.whole.has(item.frame)} onChange={(value) => setWhole(item.frame, !value)} title={item.lines.join(" · ")} />}
              {item.changes.map((change) => (
                <Choice key={change.id} checked={!choice.left[item.frame].has(change.id)} kind={KINDS[change.kind]} title={change.label} detail={change.detail} reason={change.reason}
                  onChange={(value) => setLeft(item.frame, value ? [...choice.left[item.frame]].filter((id) => id !== change.id) : [...choice.left[item.frame], change.id])} />
              ))}
            </section>
          ))}
          {diff.added.length > 0 && (
            <section className="rounded-lg border border-line p-3">
              <h3 className="text-sm font-semibold text-ink">Nouveaux écrans</h3>
              {diff.added.map((item) => <Choice key={item.frame} checked={!choice.whole.has(item.frame)} onChange={(value) => setWhole(item.frame, !value)} title={item.name} detail={item.suggestion ? `suggestion dans le plan : ${item.suggestion}` : "ira dans le tiroir du plan"} />)}
            </section>
          )}
          {diff.removed.length > 0 && (
            <section className="rounded-lg border border-line p-3">
              <h3 className="text-sm font-semibold text-ink">Écrans disparus de Figma</h3>
              {diff.removed.map((item) => <Choice key={item.frame} checked={!choice.whole.has(item.frame)} onChange={(value) => setWhole(item.frame, !value)} title={`Retirer « ${item.name} »`}
                detail={item.screen ? "sa carte garderait sa place, sans maquette" : ""} reason={item.interactions ? `porte ${plural(item.interactions, "interaction", "interactions")}` : null} />)}
            </section>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">
          {!nothing && <p className="mr-auto text-[13px] text-ink-muted" aria-live="polite">{plural(total - leftOut, "changement repris", "changements repris")} sur {total}</p>}
          <button ref={cancel} type="button" className="btn-secondary btn-sm" onClick={onCancel}>Annuler le réimport</button>
          <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => onApply(refused())}>{nothing ? "Importer quand même" : "Appliquer mes choix"}</button>
        </div>
      </div>
    </div>
  );
}

function Choice({ checked, onChange, kind, title, detail, reason }: { checked: boolean; onChange: (value: boolean) => void; kind?: string; title: string; detail?: string; reason?: string | null }) {
  return (
    <label className="mt-2 flex cursor-pointer items-start gap-2.5 text-[13px]">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className={`min-w-0 ${checked ? "text-ink" : "text-ink-muted"}`}>
        {kind && <span className="chip mr-1.5 px-2 py-0 text-[11px]">{kind}</span>}
        <span className="font-medium">{title}</span>{detail && <span className="text-ink-muted"> · {detail}</span>}
        {reason && <span className="block text-warning-text">{reason}</span>}
      </span>
    </label>
  );
}

const PROP_LABELS: Record<string, string> = {
  backgroundColor: "Fond", color: "Couleur du texte", borderColor: "Bordure", borderWidth: "Épaisseur de bordure", borderRadius: "Arrondi",
  padding: "Marge interne", gap: "Espacement", fontSize: "Taille du texte", fontWeight: "Graisse", opacity: "Opacité", boxShadow: "Ombre",
};
