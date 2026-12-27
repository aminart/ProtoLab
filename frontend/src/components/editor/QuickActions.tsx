import { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, Layers, MessageSquare, Send, SlidersHorizontal, SquareStack, Trash2, X } from "lucide-react";
import { ScreenChoices, linkOrigin } from "./LeadsTo";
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
  { id: "variable", label: "Changer une variable", hint: "connecté, rôle, panier…", icon: SlidersHorizontal },
  { id: "none", label: "Aucune action", hint: "ne fait rien", icon: X },
];

/** The quick action an element has, from its behaviour or its link. */
function currentTile(model: Model, screen: Screen, node: PNode, action: Action | undefined): string | null {
  const target = action?.target ?? (node.nav?.kind === "navigate" ? node.nav.screen : null);
  const goal = target ? model.screens.find((item) => item.id === target) : undefined;
  if (action?.type === "submit") return "submit";
  if (action?.type === "variable") return "variable";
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
          {items === pages ? <ScreenChoices model={model} screen={screen} pages={pages} /> : items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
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
      {shown === current && !action && node.nav && <p className="hint">{linkOrigin(node)}</p>}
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
      {(shown === "go" || shown === "modal" || shown === "state") && action?.type === "navigate" && (
        <label className="flex items-center gap-2 text-[12px] text-ink-muted">
          Animation
          <select className="input-area min-h-[30px] flex-1 py-0.5 text-[12px]" value={action.transition ?? ""} onChange={(event) => void onSet({ ...action, transition: event.target.value || undefined } as Record<string, unknown>)}>
            <option value="">Celle du prototype</option>
            <option value="none">Instantané</option>
            <option value="fade">Fondu</option>
            <option value="slide">Glissement</option>
            <option value="smart">Intelligente</option>
          </select>
        </label>
      )}
      {shown === "variable" && <VariableAction model={model} action={action} pages={pages} onSet={onSet} />}
      {shown === "delete" && !lists.length && <p className="hint">Cet écran n’a pas de liste reliée aux données : réglez d’abord la liste (sélectionnez-la).</p>}
      {shown === "back" && <p className="hint flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" aria-hidden />Revient à l’écran précédent, ou ferme la modale.</p>}
    </div>
  );
}

function VariableAction({ model, action, pages, onSet }: { model: Model; action: Action | undefined; pages: Screen[]; onSet: (value: Record<string, unknown> | null) => Promise<void> }) {
  const variables = model.variables ?? [];
  if (!variables.length) return <p className="hint">Aucune variable : créez-en dans le menu « … » en haut, « Réglages du prototype » (connecté, rôle, panier…).</p>;
  const current = action?.type === "variable" ? action : null;
  const variable = variables.find((item) => item.name === current?.variable) ?? variables[0];
  const op = current?.op ?? (variable.type === "bool" ? "toggle" : variable.type === "number" ? "add" : "set");
  const save = (next: Partial<Action>) => void onSet({ type: "variable", entity: null, target: current?.target ?? null, variable: variable.name, op, value: current?.value ?? (variable.type === "choice" ? variable.options[0] : 1), ...next });
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2.5 text-[12px] text-ink-muted">
      <label className="flex items-center gap-2">Variable
        <select className="input-area min-h-[30px] flex-1 py-0.5 text-[12px]" value={variable.name} onChange={(event) => {
          const chosen = variables.find((item) => item.name === event.target.value)!;
          save({ variable: chosen.name, op: chosen.type === "bool" ? "toggle" : chosen.type === "number" ? "add" : "set", value: chosen.type === "choice" ? chosen.options[0] : 1 });
        }}>
          {variables.map((item) => <option key={item.name} value={item.name}>{item.label}</option>)}
        </select>
      </label>
      {variable.type === "bool" && (
        <select className="input-area min-h-[30px] py-0.5 text-[12px]" aria-label="Changement" value={op === "toggle" ? "toggle" : String(current?.value)} onChange={(event) => event.target.value === "toggle" ? save({ op: "toggle" }) : save({ op: "set", value: event.target.value === "true" })}>
          <option value="toggle">Bascule oui / non</option>
          <option value="true">Passe à oui</option>
          <option value="false">Passe à non</option>
        </select>
      )}
      {variable.type === "choice" && (
        <select className="input-area min-h-[30px] py-0.5 text-[12px]" aria-label="Nouvelle valeur" value={String(current?.value ?? variable.options[0])} onChange={(event) => save({ op: "set", value: event.target.value })}>
          {variable.options.map((option) => <option key={option} value={option}>Passe à {option}</option>)}
        </select>
      )}
      {variable.type === "number" && (
        <select className="input-area min-h-[30px] py-0.5 text-[12px]" aria-label="Changement" value={`${op}:${String(current?.value ?? 1)}`} onChange={(event) => {
          const [nextOp, value] = event.target.value.split(":");
          save({ op: nextOp as Action["op"], value: Number(value) });
        }}>
          <option value="add:1">Ajoute 1</option>
          <option value="add:-1">Retire 1</option>
          <option value="set:0">Remet à 0</option>
        </select>
      )}
      <label className="flex items-center gap-2">Puis
        <select className="input-area min-h-[30px] flex-1 py-0.5 text-[12px]" value={current?.target ?? ""} onChange={(event) => save({ target: event.target.value || null })}>
          <option value="">reste sur l’écran</option>
          {pages.map((item) => <option key={item.id} value={item.id}>va à {item.name}</option>)}
        </select>
      </label>
    </div>
  );
}
