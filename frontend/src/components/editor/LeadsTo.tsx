import { useState } from "react";
import { CornerDownRight, Loader2 } from "lucide-react";
import type { Model, PNode, Screen } from "../../player/types";
import { currentTarget } from "./describe";

/**
 * « Mène à… » : relier l'élément sélectionné à un écran sans passer par le modèle. Les écrans
 * prévus depuis cet écran (arborescence, flow) sont proposés en premier.
 */
export function LeadsTo({ model, screen, node, onSet }: {
  model: Model;
  screen: Screen;
  node: PNode;
  onSet: (target: string | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const value = currentTarget(screen, node) ?? "";
  const ownLink = Boolean(screen.behaviors.actions?.[node.id]);
  const names = new Map(model.screens.map((item) => [item.id, item.name]));
  const planned = [...new Set(screen.links.filter((link) => link.source !== "global").map((link) => link.target))].filter((id) => names.has(id));
  const globals = [...new Set(screen.links.filter((link) => link.source === "global").map((link) => link.target))].filter((id) => names.has(id));
  const others = model.screens.filter((item) => item.id !== screen.id && !planned.includes(item.id) && !globals.includes(item.id));

  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-xs">
        <span className="flex shrink-0 items-center gap-1 text-ink-subtle">
          <CornerDownRight className="h-3.5 w-3.5" aria-hidden />
          Mène à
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
            {ownLink ? "Ne mène nulle part (retirer le lien)" : "Choisir un écran…"}
          </option>
          {planned.length > 0 && (
            <optgroup label="Prévus depuis cet écran">
              {planned.map((id) => (
                <option key={id} value={id}>
                  {names.get(id)}
                </option>
              ))}
            </optgroup>
          )}
          {globals.length > 0 && (
            <optgroup label="Écrans globaux">
              {globals.map((id) => (
                <option key={id} value={id}>
                  {names.get(id)}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={planned.length || globals.length ? "Autres écrans" : "Écrans"}>
            {others.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
            <option value="back">← Écran précédent</option>
          </optgroup>
        </select>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" aria-hidden />}
      </label>
      {value && !ownLink && <p className="pl-[70px] text-[11px] text-ink-subtle">{node.nav?.source === "auto" ? (node.nav.rule === "back" ? "Relié par l’arbre : « Retour » revient à la carte parente." : "Relié par l’arbre : « Valider » mène à la carte suivante.") : node.nav?.from_flow ? "Lien prévu par la structure, repris d’office." : "Lien venu de Figma."} Choisir un autre écran le remplace.</p>}
    </div>
  );
}
