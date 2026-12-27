import { useState } from "react";
import { CornerDownRight, Loader2 } from "lucide-react";
import type { Model, PNode, Screen } from "../../player/types";
import { currentTarget } from "./describe";

/** Les écrans où un élément peut être relié : ceux prévus depuis cet écran (arborescence, flow) d'abord. */
export function ScreenChoices({ model, screen, pages }: { model: Model; screen: Screen; pages?: Screen[] }) {
  const items = pages ?? model.screens.filter((item) => item.id !== screen.id);
  const names = new Map(items.map((item) => [item.id, item.name]));
  const targets = (global: boolean) => [...new Set(screen.links.filter((link) => (link.source === "global") === global).map((link) => link.target))].filter((id) => names.has(id));
  const planned = targets(false);
  const globals = targets(true).filter((id) => !planned.includes(id));
  const others = items.filter((item) => !planned.includes(item.id) && !globals.includes(item.id));
  const group = (label: string, ids: string[]) => ids.length > 0 && (
    <optgroup label={label}>
      {ids.map((id) => <option key={id} value={id}>{names.get(id)}</option>)}
    </optgroup>
  );
  return (
    <>
      {group("Prévus depuis cet écran", planned)}
      {group("Écrans globaux", globals)}
      {group(planned.length || globals.length ? "Autres écrans" : "Écrans", others.map((item) => item.id))}
    </>
  );
}

/** D'où vient un lien que l'on n'a pas choisi soi-même. */
export function linkOrigin(node: PNode): string {
  const origin = node.nav?.source === "auto"
    ? node.nav.rule === "back" ? "Relié par l’arbre : « Retour » revient à la carte parente." : "Relié par l’arbre : « Valider » passe à la carte suivante."
    : node.nav?.from_flow ? "Lien prévu par la structure, repris d’office." : "Lien venu de Figma.";
  return `${origin} Choisir un autre écran le remplace.`;
}

/** « Relier à » : dans le chat, relier l'élément choisi à un écran sans passer par le modèle. */
export function LeadsTo({ model, screen, node, onSet }: {
  model: Model;
  screen: Screen;
  node: PNode;
  onSet: (target: string | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const value = currentTarget(screen, node) ?? "";
  const ownLink = Boolean(screen.behaviors.actions?.[node.id]);

  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-xs">
        <span className="flex shrink-0 items-center gap-1 text-ink-subtle">
          <CornerDownRight className="h-3.5 w-3.5" aria-hidden />
          Relier à
        </span>
        <select
          className="input-area min-h-[34px] flex-1 py-1 text-[13px]"
          value={value}
          disabled={busy}
          onChange={async (event) => {
            setBusy(true);
            try {
              await onSet(event.target.value || null);
            } finally {
              setBusy(false);
            }
          }}
        >
          <option value="" disabled={!ownLink}>
            {ownLink ? "Retirer le lien" : "Choisir un écran…"}
          </option>
          <ScreenChoices model={model} screen={screen} />
          <option value="back">← Écran précédent</option>
        </select>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" aria-hidden />}
      </label>
      {value && !ownLink && <p className="pl-[70px] text-[11px] text-ink-subtle">{linkOrigin(node)}</p>}
    </div>
  );
}
