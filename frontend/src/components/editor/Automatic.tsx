import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { plural } from "../../lib/files";
import type { AutomaticItem, Model, PNode, Screen } from "../../player/types";
import { findNode, findParent, nodeLabel, walk } from "./describe";

/**
 * Ce que fait seul l'élément choisi. Un clic dans l'aperçu prend le bouton plutôt que son texte : ce que
 * font ses textes compte aussi. De même, un texte dit ce qui est désactivé autour de lui, pour le remettre.
 */
export function automaticFor(screen: Screen, node: PNode): AutomaticItem[] {
  const items = screen.automatic ?? [];
  if (!items.length) return [];
  const around = new Set<string>();
  for (let parent = findParent(screen.root, node.id); parent && parent.id !== screen.root?.id; parent = findParent(screen.root, parent.id)) around.add(parent.id);
  const inside = new Set<string>();
  if (node.role || node.nav || node.component || screen.behaviors.actions?.[node.id]) walk(node, (child) => inside.add(child.id));
  return items.filter((item) => item.node === node.id || item.nodes?.includes(node.id) || inside.has(item.node) || (!item.on && !item.held && around.has(item.node)));
}

/** « Automatique » : une case par réaction, et sa raison en une ligne. */
export function AutomaticSection({ items, onChange }: { items: AutomaticItem[]; onChange: (item: AutomaticItem, on: boolean) => Promise<void> }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-2.5 border-t border-line pt-3">
      <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Automatique</h2>
      {items.map((item) => (
        <label key={item.id} className={`flex items-start gap-2 text-[13px] ${item.held ? "" : "cursor-pointer"}`}>
          <input type="checkbox" className="mt-0.5" checked={item.on} disabled={Boolean(item.held)} onChange={(event) => void onChange(item, event.target.checked)} />
          <span className="min-w-0">
            <span className={item.on ? "text-ink" : "text-ink-muted"}>{item.label}</span>
            <span className="block text-[12px] leading-snug text-ink-subtle">{item.held ?? item.why}</span>
          </span>
        </label>
      ))}
    </section>
  );
}

/** « Automatismes » : une case par famille pour tout le prototype ; dépliée, les éléments concernés. */
export function AutomaticFamilies({ model, onFamily, onElement }: { model: Model; onFamily: (family: string, on: boolean) => Promise<void>; onElement: (screen: string, node: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const families = model.automatic ?? [];
  const groups = [...new Set(families.map((family) => family.group))];
  if (!families.length) return <p className="text-[13px] text-ink-muted">Rien ne réagit tout seul dans ce prototype.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-bold text-ink">Automatismes</p>
      {groups.map((group) => (
        <section key={group} className="flex flex-col gap-0.5" aria-label={group}>
          <h3 className="pb-0.5 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{group}</h3>
          {families.filter((family) => family.group === group).map((family) => (
            <div key={family.id}>
              <div className="flex min-h-[32px] items-center gap-2 text-[13px]">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={family.on} onChange={(event) => void onFamily(family.id, event.target.checked)} />
                  <span className={family.on ? "text-ink" : "text-ink-muted"}>{family.label}</span>
                </label>
                {family.count > 0 && (
                  <button type="button" className="inline-flex min-h-[28px] items-center gap-0.5 rounded-md px-1.5 text-ink-subtle hover:bg-surface-3" aria-expanded={open === family.id}
                    aria-label={`${family.label} : ${plural(family.count, "élément", "éléments")}`} onClick={() => setOpen(open === family.id ? null : family.id)}>
                    {family.count}
                    <ChevronRight className={`h-4 w-4 transition-transform ${open === family.id ? "rotate-90" : ""}`} aria-hidden />
                  </button>
                )}
              </div>
              {open === family.id && <Elements model={model} family={family.id} onElement={onElement} />}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function Elements({ model, family, onElement }: { model: Model; family: string; onElement: (screen: string, node: string) => void }) {
  return (
    <ul className="mb-1.5 ml-[22px] flex flex-col border-l border-line pl-1.5">
      {model.screens.flatMap((screen) => (screen.automatic ?? []).filter((item) => item.family === family).map((item) => {
        const node = findNode(screen.root, item.node);
        return (
          <li key={`${screen.id}:${item.id}`}>
            <button type="button" className="w-full rounded-md px-2 py-1 text-left text-[13px] hover:bg-surface-3" title={item.why} onClick={() => onElement(screen.id, item.node)}>
              <span className="flex gap-2">
                <span className={`min-w-0 flex-1 truncate ${item.on ? "text-ink-body" : "text-ink-subtle"}`}>{node && node.id !== screen.root?.id ? nodeLabel(node) : screen.name}</span>
                {!item.on && <span className="shrink-0 text-[12px] text-ink-subtle">désactivé</span>}
              </span>
              <span className="block truncate text-[12px] text-ink-subtle">{screen.name} · {item.label}</span>
            </button>
          </li>
        );
      }))}
    </ul>
  );
}
