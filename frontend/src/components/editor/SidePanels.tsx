import { useState } from "react";
import { Check, CircleDashed, Download, Lock, Play, Trash2, X } from "lucide-react";
import type { Model, Screen } from "../../player/types";
import { formatDateTime, plural } from "../../lib/files";
import type { VersionInfo } from "../../lib/types";
import { BusyButton } from "../ui";
import { interactions, nodeLabel, wiredTargets, type InteractionRow } from "./describe";
import { filledIn, passedFrom } from "./kept";
import { Places } from "./Places";

const GROUPS: { kind: InteractionRow["kind"]; title: string }[] = [
  { kind: "actions", title: "Clics" },
  { kind: "rules", title: "Règles" },
  { kind: "gestures", title: "Gestes" },
  { kind: "figma", title: "Liens venus de Figma" },
  { kind: "fields", title: "Champs" },
  { kind: "lists", title: "Listes" },
  { kind: "bindings", title: "Textes liés aux données" },
  { kind: "visibility", title: "Affichage conditionnel" },
];

/** Tout ce que fait l'écran, pour vérifier d'un coup d'œil ; un clic sélectionne l'élément. */
export function InteractionsPanel({ model, screen, names, profiles, selected, onSelect, onOpen, onRemove }: {
  model: Model;
  screen: Screen | null;
  names: Map<string, string>;
  profiles?: Map<string, string>;
  selected: string | null;
  onSelect: (id: string) => void;
  /** An element of another screen. */
  onOpen: (screen: string, node: string) => void;
  onRemove: (row: InteractionRow) => void;
}) {
  if (!screen?.root) return <p className="p-4 text-sm text-ink-muted">Cet écran n’a pas encore de maquette.</p>;
  const rows = interactions(screen, names, profiles);
  const passing = passedFrom(model, screen);
  const filled = filledIn(model, screen);
  const wired = wiredTargets(screen);
  const planned = [...new Map(screen.links.filter((link) => link.source !== "global").map((link) => [link.target, link])).values()];
  return (
    <div className="flex flex-col gap-4 overflow-y-auto p-4">
      {planned.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Liens prévus</h2>
          <p className="text-xs leading-snug text-ink-subtle">D’après l’arborescence ou le flow. Pour relier un élément, sélectionnez-le dans l’aperçu puis choisissez « Aller à un écran ».</p>
          <ul className="flex flex-col gap-1">
            {planned.map((link) => {
              const done = wired.has(link.target);
              return (
                <li key={link.target} className="flex items-center gap-2 text-[13px]">
                  {done ? <Check className="h-4 w-4 shrink-0 text-success-text" aria-hidden /> : <CircleDashed className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />}
                  <span className={`min-w-0 flex-1 truncate ${done ? "text-ink" : "text-ink-muted"}`}>{names.get(link.target) ?? link.target}</span>
                  <span className="text-xs text-ink-subtle">{done ? "relié" : "à relier"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {passing.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Ce que les clics transmettent">
          <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Ce que les clics transmettent</h2>
          {passing.map((item) => (
            <div key={item.values} className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px]">
              <p className="font-medium text-ink">{item.values}</p>
              <div className="flex flex-wrap gap-1">
                {item.nodes.map((node) => (
                  <button key={node.id} type="button" aria-pressed={node.id === selected} onClick={() => onSelect(node.id)}
                    className={`max-w-full truncate rounded-md border px-1.5 py-0.5 ${node.id === selected ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-ink-body hover:border-line-strong"}`}>{nodeLabel(node)}</button>
                ))}
              </div>
              <Places label="Affiché dans" places={item.to} onOpen={onOpen} />
            </div>
          ))}
        </section>
      )}
      {filled.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Textes remplis par un clic">
          <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Textes remplis par un clic</h2>
          {filled.map(({ node, value, from }) => (
            <div key={node.id} className={`rounded-lg border px-3 py-2 text-[13px] ${node.id === selected ? "border-accent bg-accent-soft" : "border-line bg-surface-2"}`}>
              <button type="button" className="block w-full text-left font-medium text-ink" onClick={() => onSelect(node.id)}><span className="font-normal text-ink-subtle">{value} · </span>{nodeLabel(node)}</button>
              <Places label="Vient de" places={from} onOpen={onOpen} />
            </div>
          ))}
        </section>
      )}
      {!rows.length && !filled.length && !passing.length && <p className="text-sm leading-normal text-ink-muted">Rien n’est encore interactif sur cet écran. Demandez-le à l’IA sous l’écran, par exemple : « Rends cet écran interactif ».</p>}
      {GROUPS.map((group) => {
        const items = rows.filter((row) => row.kind === group.kind);
        if (!items.length) return null;
        return (
          <section key={group.kind} className="flex flex-col gap-2">
            <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{group.title}</h2>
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
        <h2 className="text-sm font-bold text-ink">Garder une version</h2>
      </div>
      <p className="text-xs leading-normal text-ink-subtle">Une copie du prototype tel qu’il est, à rouvrir ou à exporter plus tard. ProtoLab en garde une tout seul à chaque test envoyé.</p>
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
          Garder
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
              Ouvrir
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
