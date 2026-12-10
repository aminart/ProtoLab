import { useState } from "react";
import { Download, Lock, Play, Trash2, X } from "lucide-react";
import type { Screen } from "../../player/types";
import { formatDateTime, plural } from "../../lib/files";
import type { VersionInfo } from "../../lib/types";
import { BusyButton } from "../ui";
import { interactions, type InteractionRow } from "./describe";

const GROUPS: { kind: InteractionRow["kind"]; title: string }[] = [
  { kind: "actions", title: "Clics" },
  { kind: "figma", title: "Liens venus de Figma" },
  { kind: "fields", title: "Champs" },
  { kind: "lists", title: "Listes" },
  { kind: "bindings", title: "Textes liés aux données" },
];

/** Tout ce que fait l'écran, pour vérifier d'un coup d'œil ; un clic sélectionne l'élément. */
export function InteractionsPanel({ screen, names, selected, onSelect, onRemove }: {
  screen: Screen | null;
  names: Map<string, string>;
  selected: string | null;
  onSelect: (id: string) => void;
  onRemove: (row: InteractionRow) => void;
}) {
  if (!screen?.root) return <p className="p-4 text-sm text-ink-muted">Cet écran n’a pas encore de maquette.</p>;
  const rows = interactions(screen, names);
  if (!rows.length) {
    return <p className="p-4 text-sm leading-normal text-ink-muted">Rien n’est encore interactif sur cet écran. Décrivez-le dans le chat, par exemple : « Rends cet écran interactif ».</p>;
  }
  return (
    <div className="flex flex-col gap-4 overflow-y-auto p-4">
      {GROUPS.map((group) => {
        const items = rows.filter((row) => row.kind === group.kind);
        if (!items.length) return null;
        return (
          <section key={group.kind} className="flex flex-col gap-2">
            <h3 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{group.title}</h3>
            {items.map((row) => (
              <div
                key={`${row.kind}:${row.key}`}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${row.key === selected ? "border-accent bg-accent-soft" : "border-line bg-surface-2"}`}
              >
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelect(row.key)}>
                  <span className="block font-medium text-ink">
                    {row.type && <span className="font-normal text-ink-subtle">{row.type} · </span>}
                    {row.label}
                  </span>
                  <span className="block text-ink-muted">{row.description}</span>
                </button>
                {row.kind !== "figma" && (
                  <button type="button" className="nn-icon-btn h-7 w-7 shrink-0 hover:text-danger-text" aria-label={`Retirer : ${row.label}`} title="Retirer" onClick={() => onRemove(row)}>
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function VersionsPanel({ versions, onFreeze, onTest, onExport, onDelete, busy }: {
  versions: VersionInfo[];
  onFreeze: (label: string) => Promise<void>;
  onTest: (versionId: string) => void;
  onExport: (versionId: string) => void;
  onDelete: (version: VersionInfo) => void;
  busy: string | null;
}) {
  const [label, setLabel] = useState("");
  return (
    <div className="flex flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center gap-2">
        <Lock className="h-4 w-4 text-ink-subtle" aria-hidden />
        <h3 className="text-sm font-bold text-ink">Figer une version</h3>
      </div>
      <p className="text-xs leading-normal text-ink-subtle">Avant une session de test : tous les participants verront exactement cette version, même si vous continuez à modifier le prototype.</p>
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Nom de la version"
          className="input-area min-h-[36px] flex-[1_1_140px]"
          placeholder={`Version ${versions.length + 1}`}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <BusyButton
          className="btn-primary btn-sm"
          busy={busy === "freeze"}
          onClick={async () => {
            await onFreeze(label);
            setLabel("");
          }}
        >
          Figer
        </BusyButton>
      </div>
      {versions.map((version) => (
        <div key={version.id} className="flex flex-col gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-medium text-ink">{version.label}</div>
              <div className="text-xs text-ink-subtle">
                {formatDateTime(version.created_at)} · {plural(version.screens, "écran", "écrans")}
              </div>
            </div>
            <button type="button" className="nn-icon-btn h-8 w-8 hover:text-danger-text" aria-label={`Supprimer ${version.label}`} onClick={() => onDelete(version)}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-soft btn-sm" onClick={() => onTest(version.id)}>
              <Play className="h-4 w-4" aria-hidden />
              Mode test
            </button>
            <BusyButton className="btn-ghost btn-sm" busy={busy === `export:${version.id}`} onClick={() => onExport(version.id)}>
              <Download className="h-4 w-4" aria-hidden />
              HTML
            </BusyButton>
          </div>
        </div>
      ))}
    </div>
  );
}
