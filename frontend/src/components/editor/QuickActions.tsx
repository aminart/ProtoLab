import { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, Layers, MessageSquare, Send, SquareStack, Trash2, X } from "lucide-react";
import type { Action, Model, PNode, Screen } from "../../player/types";

type Tile = { id: string; label: string; hint: string; icon: typeof ArrowRight };
const TILES: Tile[] = [
  { id: "go", label: "Aller à un écran", hint: "une carte de l’arbre", icon: ArrowRight },
  { id: "modal", label: "Ouvrir une modale", hint: "ou un message", icon: SquareStack },
  { id: "submit", label: "Envoyer le formulaire", hint: "vérifie les champs", icon: Send },
  { id: "state", label: "Afficher un état", hint: "vide, erreur, filtre…", icon: Layers },
  { id: "delete", label: "Supprimer la ligne", hint: "dans une liste", icon: Trash2 },
  { id: "back", label: "Revenir", hint: "écran précédent", icon: ArrowLeft },
  { id: "message", label: "Afficher un message", hint: "succès, info", icon: MessageSquare },
  { id: "none", label: "Aucune action", hint: "ne fait rien", icon: X },
];

/** The quick action an element has, from its behaviour or its link. */
function currentTile(model: Model, screen: Screen, node: PNode, action: Action | undefined): string | null {
  const target = action?.target ?? (node.nav?.kind === "navigate" ? node.nav.screen : null);
  const goal = target ? model.screens.find((item) => item.id === target) : undefined;
  if (action?.type === "submit") return "submit";
  if (action?.type === "delete") return "delete";
  if (action?.type === "back" || node.nav?.kind === "back") return "back";
  if (goal?.state_of === screen.id || (screen.state_of && goal?.state_of === screen.state_of)) return "state";
  if (goal?.overlay) return goal.overlay.auto_close !== undefined || goal.overlay.position === "TOP_CENTER" ? "message" : "modal";
  if (goal) return "go";
  return null;
}

/**
 * Actions en un clic : ce que fait l'élément, choisi parmi les cas courants. ProtoLab règle le
 * reste (vérification des champs, écran suivant d'après l'arbre, fermeture d'une modale).
 */
export function QuickActions({ model, screen, node, action, onSet }: {
  model: Model;
  screen: Screen;
  node: PNode;
  action: Action | undefined;
  onSet: (value: Record<string, unknown> | null) => Promise<void>;
}) {
  const current = currentTile(model, screen, node, action);
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ?? current;
  const card = screen.state_of ?? screen.id;
  const states = model.screens.filter((item) => item.state_of === card && item.id !== screen.id);
  const overlays = model.screens.filter((item) => item.overlay);
  const modals = overlays.filter((item) => !(item.overlay?.auto_close !== undefined || item.overlay?.position === "TOP_CENTER"));
  const messages = overlays.filter((item) => !modals.includes(item));
  const pages = model.screens.filter((item) => !item.overlay && item.id !== screen.id);
  const target = action?.target ?? (node.nav?.kind === "navigate" ? node.nav.screen ?? "" : "");
  const lists = Object.values(screen.behaviors.lists ?? {});

  const choose = (tile: string) => {
    setOpen(tile);
    if (tile === "back") void onSet({ type: "back", target: null, entity: null });
    if (tile === "none") void onSet(null);
    if (tile === "submit") void onSet({ type: "submit", target: action?.type === "submit" ? action.target : null, entity: action?.entity ?? null, disabled_until_valid: action?.disabled_until_valid ?? false });
    if (tile === "delete" && lists[0]) void onSet({ type: "delete", target: null, entity: lists[0].entity });
  };
  const goTo = (id: string) => id && void onSet({ type: "navigate", target: id, entity: null });
  const picker = (label: string, items: Screen[], empty: string) => (
    <label className="flex flex-col gap-1 text-[12px] text-ink-muted">
      {label}
      {items.length ? (
        <select className="input-area min-h-[34px] py-1 text-[13px]" value={items.some((item) => item.id === target) ? target : ""} onChange={(event) => goTo(event.target.value)}>
          <option value="" disabled>Choisir…</option>
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      ) : (
        <span className="hint">{empty}</span>
      )}
    </label>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-1.5">
        {TILES.map((tile) => {
          const Icon = tile.icon;
          const on = shown === tile.id;
          return (
            <button
              key={tile.id}
              type="button"
              aria-pressed={on}
              onClick={() => choose(tile.id)}
              className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[12px] font-medium transition ${on ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong bg-surface text-ink hover:border-accent"}`}
            >
              <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                {tile.label}
                <span className="block text-[11px] font-normal text-ink-subtle">{tile.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      {shown === "go" && picker("Écran", pages, "Aucun autre écran.")}
      {shown === "modal" && picker("Modale", modals, "Aucune modale : ajoutez une carte « Modale » dans l’arbre.")}
      {shown === "message" && picker("Message", messages, "Aucun message : ajoutez une carte « Message » dans l’arbre.")}
      {shown === "state" && picker("État de cet écran", [...(screen.state_of ? model.screens.filter((item) => item.id === screen.state_of) : []), ...states], "Cet écran n’a pas d’état : glissez une variante sur sa carte dans l’arbre.")}
      {shown === "submit" && (
        <div className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2.5 text-[12px] text-ink-muted">
          <p>Vérifie les champs ; s’ils sont valides, {node.nav?.screen || action?.target ? <>va à <b className="text-ink">{model.screens.find((item) => item.id === (action?.target ?? node.nav?.screen))?.name}</b></> : "reste sur l’écran"}.</p>
          {picker("Puis aller à", pages, "")}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(action?.disabled_until_valid)} onChange={(event) => void onSet({ type: "submit", target: action?.target ?? null, entity: action?.entity ?? null, disabled_until_valid: event.target.checked })} />
            Désactivé tant que le formulaire n’est pas valide
          </label>
        </div>
      )}
      {shown === "delete" && !lists.length && <p className="hint">Cet écran n’a pas de liste reliée aux données : réglez d’abord la liste (sélectionnez-la).</p>}
      {shown === "back" && <p className="hint flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" aria-hidden />Revient à l’écran précédent, ou ferme la modale.</p>}
    </div>
  );
}
