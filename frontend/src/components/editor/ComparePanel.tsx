import { useState } from "react";
import { Loader2, ScanSearch, X } from "lucide-react";

export type CompareMode = "overlay" | "difference" | "highlight";

export interface CompareState {
  mode: CompareMode;
  opacity: number;
  highlight: string | null;
}

/**
 * Comparer le prototype au rendu Figma de l'écran : superposition avec transparence, mode
 * différence, et mesure des pixels qui diffèrent (affichés en rouge). Avec un modèle qui lit les
 * images, il décrit les écarts.
 */
export function ComparePanel({ state, onChange, onMeasure, onDescribe, onClose, vision }: {
  state: CompareState;
  onChange: (state: CompareState) => void;
  onMeasure: () => Promise<number | null>;
  onDescribe: () => Promise<{ zone: string; description: string; importance: string }[] | null>;
  onClose: () => void;
  vision: boolean;
}) {
  const [busy, setBusy] = useState<"measure" | "describe" | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [differences, setDifferences] = useState<{ zone: string; description: string; importance: string }[] | null>(null);
  const modes: [CompareMode, string][] = [
    ["overlay", "Superposer"],
    ["difference", "Différence"],
    ["highlight", "Écarts en rouge"],
  ];
  return (
    <div className="flex flex-col gap-2 border-b border-line bg-surface px-4 py-2.5 sm:px-6" role="region" aria-label="Comparaison avec Figma">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-ink">Comparer à Figma</span>
        <div className="inline-flex h-9 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Affichage">
          {modes.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={state.mode === value}
              disabled={value === "highlight" && !state.highlight}
              title={value === "highlight" && !state.highlight ? "Mesurez d’abord l’écart" : undefined}
              onClick={() => onChange({ ...state, mode: value })}
              className={`rounded-lg px-3 text-[13px] font-medium disabled:opacity-40 ${state.mode === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {state.mode === "overlay" && (
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            Figma
            <input type="range" min={0} max={100} value={state.opacity} onChange={(event) => onChange({ ...state, opacity: Number(event.target.value) })} aria-label="Opacité de la maquette Figma" />
            {state.opacity} %
          </label>
        )}
        <button
          type="button"
          className="btn-soft btn-sm"
          disabled={busy !== null}
          onClick={async () => {
            setBusy("measure");
            setPercent(await onMeasure());
            setBusy(null);
          }}
        >
          {busy === "measure" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ScanSearch className="h-4 w-4" aria-hidden />}
          Mesurer l’écart
        </button>
        {percent !== null && (
          <span className={`chip ${percent < 3 ? "chip-success" : percent < 10 ? "chip-warning" : "chip-danger"}`}>
            {percent.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % des pixels diffèrent
          </span>
        )}
        {vision && (
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={busy !== null}
            onClick={async () => {
              setBusy("describe");
              setDifferences(await onDescribe());
              setBusy(null);
            }}
          >
            {busy === "describe" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Décrire les écarts
          </button>
        )}
        <button type="button" className="nn-icon-btn ml-auto h-8 w-8" aria-label="Fermer la comparaison" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {differences && (
        <ul className="flex flex-col gap-1 text-[13px]">
          {differences.length === 0 && <li className="text-ink-muted">Le modèle ne voit pas d’écart notable.</li>}
          {differences.map((item, index) => (
            <li key={index} className="flex gap-2">
              <span className={`chip shrink-0 ${item.importance === "forte" ? "chip-danger" : item.importance === "moyenne" ? "chip-warning" : ""}`}>{item.importance}</span>
              <span className="text-ink-body">
                {item.zone && <span className="font-medium text-ink">{item.zone} : </span>}
                {item.description}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
