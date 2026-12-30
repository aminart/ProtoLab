import { useState } from "react";
import { Eye, Plus, X } from "lucide-react";
import { ScreenChoices, linkOrigin } from "./LeadsTo";
import { nodeLabel, walk } from "./describe";
import type { Action, Branch, Model, PNode, Screen } from "../../player/types";

const ACTIONS: [string, string][] = [
  ["none", "Aucune action"], ["go", "Aller à un écran"], ["back", "Revenir"], ["submit", "Envoyer le formulaire"], ["modal", "Ouvrir une fenêtre"],
  ["message", "Afficher un message"], ["state", "Montrer une variante de l’écran"], ["delete", "Supprimer la ligne"], ["variable", "Changer une variable"],
];

/** The quick action an element has, from its behaviour or its link. */
function currentTile(model: Model, screen: Screen, node: PNode, action: Action | undefined): string | null {
  const target = action?.target ?? (node.nav?.kind === "navigate" ? node.nav.screen : null);
  const goal = target ? model.screens.find((item) => item.id === target) : undefined;
  if (action?.type === "submit") return "submit";
  if (action?.type === "variable") return "variable";
  if (action?.type === "delete") return "delete";
  if (action?.type === "collect" || action?.type === "step") return action.type;
  if (action?.type === "back" || node.nav?.kind === "back") return "back";
  if (goal?.state_of === screen.id || (screen.state_of && goal?.state_of === screen.state_of)) return "state";
  if (goal?.overlay) return goal.overlay.auto_close !== undefined || goal.overlay.position === "TOP_CENTER" ? "message" : "modal";
  if (goal) return "go";
  return null;
}

/**
 * Au clic : ce que fait l'élément, choisi parmi les cas courants. ProtoLab règle le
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
    setOpen(tile === "none" ? null : tile);
    if (tile === "back") void onSet({ type: "back", target: null, entity: null });
    if (tile === "none") void onSet(null);
    if (tile === "submit") void onSet({ type: "submit", target: action?.type === "submit" ? action.target : null, entity: action?.entity ?? null, disabled_until_valid: action?.disabled_until_valid ?? false });
    if (tile === "delete" && lists[0]) void onSet({ type: "delete", target: null, entity: lists[0].entity });
  };
  const goTo = (id: string) => id && void onSet({ ...(shown === "submit" && action ? action : {}), type: shown === "submit" ? "submit" : "navigate", target: id, entity: shown === "submit" ? action?.entity ?? null : null, ...(action?.branches?.length ? { branches: action.branches } : {}) });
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
      <select aria-label="Ce que fait un clic" className="input-area min-h-[36px] py-1 text-[13px]" value={shown ?? "none"} onChange={(event) => choose(event.target.value)}>
        {ACTIONS.filter(([id]) => id !== "none" || !node.nav || action).map(([id, label]) => <option key={id} value={id}>{id === "none" && node.nav ? "Comme à l’origine" : label}</option>)}
        {shown === "collect" && <option value="collect">Ajouter à « {listName(model, action?.into)} »</option>}
        {shown === "step" && <option value="step">{Number(action?.value) < 0 ? "Retirer un exemplaire" : "Ajouter un exemplaire"}</option>}
      </select>
      {shown === "go" && picker("Écran", pages, "Aucun autre écran.")}
      {shown === "modal" && picker("Fenêtre", modals, "Aucune fenêtre : ajoutez une carte « Fenêtre » dans le plan.")}
      {shown === "message" && picker("Message", messages, "Aucun message : ajoutez une carte « Message » dans le plan.")}
      {shown === "state" && picker("Variante de cet écran", [...(screen.state_of ? model.screens.filter((item) => item.id === screen.state_of) : []), ...states], "Cet écran n’a pas de variante : glissez-en une sur sa carte dans le plan.")}
      {shown === current && !action && node.nav && <p className="hint">{linkOrigin(node)}</p>}
      {shown === "submit" && (
        <div className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2.5 text-[12px] text-ink-muted">
          <p>Vérifie les champs ; s’ils sont valides, {node.nav?.screen || action?.target ? <>va à <b className="text-ink">{model.screens.find((item) => item.id === (action?.target ?? node.nav?.screen))?.name}</b></> : "reste sur l’écran"}.</p>
          {picker("Puis aller à", pages, "")}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(action?.disabled_until_valid)} onChange={(event) => void onSet({ ...(action ?? {}), type: "submit", target: action?.target ?? null, entity: action?.entity ?? null, disabled_until_valid: event.target.checked })} />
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
      {shown === "collect" && picker("Puis aller à", pages, "")}
      {(shown === "submit" || (shown === "go" && target)) && (
        <Cases model={model} screen={screen} pages={pages} branches={action?.branches ?? []}
          onChange={(branches) => void onSet({ ...(action ?? { type: shown === "submit" ? "submit" : "navigate", target, entity: null }), branches })} />
      )}
      {shown === "variable" && <VariableAction model={model} action={action} pages={pages} onSet={onSet} />}
      {shown === "delete" && !lists.length && <p className="hint">Cet écran n’a pas de liste reliée aux données : réglez d’abord la liste (sélectionnez-la).</p>}
      {shown === "back" && <p className="hint flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" aria-hidden />Revient à l’écran précédent, ou ferme la fenêtre.</p>}
    </div>
  );
}

const listName = (model: Model, name: string | undefined) => model.entities.find((item) => item.name === name)?.label ?? name ?? "";

const CASE_CONTROL = "input-area min-h-[32px] min-w-0 flex-1 py-0.5 text-[12px]";
const TESTS: Record<string, [Branch["op"], string][]> = {
  typed: [["!=", "n’est pas"], ["==", "est"], ["empty", "est vide"], ["not_empty", "est rempli"], [">", "est plus grand que"], ["<", "est plus petit que"]],
  checked: [["empty", "n’est pas cochée"], ["not_empty", "est cochée"]],
  count: [["empty", "est vide"], ["not_empty", "n’est pas vide"], [">", "a plus de"], ["<", "a moins de"]],
  variable: [["==", "est"], ["!=", "n’est pas"], [">", "est plus grand que"], ["<", "est plus petit que"]],
};
const isPassword = (name: string) => /mot_de_passe|password|mdp/.test(name);

/** « Si le mot de passe n'est pas 1234, dire Mot de passe incorrect »: what changes the way, one line per case. */
function Cases({ model, screen, pages, branches, onChange }: { model: Model; screen: Screen; pages: Screen[]; branches: Branch[]; onChange: (next: Branch[]) => void }) {
  const [draft, setDraft] = useState<Branch | null>(null);
  const subjects: { key: string; label: string }[] = [];
  const seen = new Set<string>();
  const add = (from: string, field: string, label: string) => {
    const key = `${from}|${field}`;
    if (!seen.has(key)) subjects.push({ key, label });
    seen.add(key);
  };
  walk(screen.root, (node) => {
    const name = screen.behaviors.fields?.[node.id]?.field;
    if (node.role === "input" && name) add("typed", name, node.input?.label.replace("*", "").trim() || nodeLabel(node));
    if (node.role === "checkbox") add("checked", node.id, `Case « ${nodeLabel(node)} »`);
  });
  for (const item of model.typed_fields ?? []) add("typed", item.name, `${item.label} (${item.screen})`);
  for (const item of model.entities) if (item.name !== "saisie" && model.screens.some((other) => Object.values(other.behaviors.lists ?? {}).some((list) => list.entity === item.name))) add("count", item.name, `Liste « ${item.label} »`);
  for (const item of model.variables ?? []) add("variable", item.name, item.label);
  if (!subjects.length) return null;
  // The cases of an analysis bear on the record made: shown in « Interactions », kept as they are.
  const own = branches.filter((branch) => branch.from);
  const kept = branches.filter((branch) => !branch.from);
  const save = (next: Branch[]) => onChange([...next, ...kept]);
  const labelOf = (branch: Branch) => subjects.find((item) => item.key === `${branch.from}|${branch.field}`)?.label ?? branch.field;
  const words = (branch: Branch) => `${labelOf(branch)} ${(TESTS[branch.from!] ?? []).find(([op]) => op === branch.op)?.[1] ?? branch.op}${branch.op === "empty" || branch.op === "not_empty" ? "" : ` « ${String(branch.value ?? "")} »`}`;
  const start = () => {
    const secret = subjects.find((item) => item.key.startsWith("typed|") && isPassword(item.key));
    const [from, field] = (secret ?? subjects[0]).key.split("|");
    setDraft({ from: from as Branch["from"], field, op: TESTS[from][0][0], value: "", target: null, message: secret ? "Mot de passe incorrect." : "" });
  };
  const noValue = draft && (draft.op === "empty" || draft.op === "not_empty");
  const ready = draft && (noValue || String(draft.value ?? "").trim()) && (draft.target || draft.message?.trim());
  return (
    <div className="flex flex-col gap-1.5 text-[12px] text-ink-muted" role="group" aria-label="Cas particuliers">
      {own.map((branch, index) => (
        <div key={index} className="flex items-start gap-1 rounded-lg bg-surface-2 py-1.5 pl-2.5 pr-1">
          <p className="min-w-0 flex-1">Si {words(branch)} : <b className="text-ink">{branch.message ? `« ${branch.message} »` : model.screens.find((item) => item.id === branch.target)?.name}</b></p>
          <button type="button" className="nn-icon-btn h-6 w-6 shrink-0" aria-label="Retirer ce cas" title="Retirer ce cas" onClick={() => save(own.filter((_, other) => other !== index))}><X className="h-3.5 w-3.5" aria-hidden /></button>
        </div>
      ))}
      {!draft ? (
        <button type="button" className="inline-flex min-h-[30px] items-center gap-1 self-start font-medium text-accent hover:underline" onClick={start}><Plus className="h-3.5 w-3.5" aria-hidden />Ajouter un cas particulier</button>
      ) : (
        <form className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2.5" onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          save([...own, { ...draft, value: noValue ? null : draft.value, message: draft.target ? undefined : draft.message }]);
          setDraft(null);
        }}>
          <label className="flex items-center gap-2"><span className="w-8 shrink-0">Si</span>
            <select className={CASE_CONTROL} value={`${draft.from}|${draft.field}`} onChange={(event) => {
              const [from, field] = event.target.value.split("|");
              setDraft({ ...draft, from: from as Branch["from"], field, op: from === draft.from ? draft.op : TESTS[from][0][0] });
            }}>
              {subjects.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-2 pl-10">
            <select className={CASE_CONTROL} aria-label="Condition" value={draft.op} onChange={(event) => setDraft({ ...draft, op: event.target.value as Branch["op"] })}>
              {TESTS[draft.from!].map(([op, label]) => <option key={op} value={op}>{label}</option>)}
            </select>
            {!noValue && <input className={CASE_CONTROL} aria-label="Valeur" autoFocus value={String(draft.value ?? "")} onChange={(event) => setDraft({ ...draft, value: event.target.value })} />}
          </div>
          <label className="flex items-center gap-2"><span className="w-8 shrink-0">Alors</span>
            <select className={CASE_CONTROL} value={draft.target ?? ""} onChange={(event) => setDraft({ ...draft, target: event.target.value || null })}>
              <option value="">afficher un message</option>
              {pages.map((item) => <option key={item.id} value={item.id}>aller à {item.name}</option>)}
            </select>
          </label>
          {!draft.target && <div className="flex pl-10"><input className={CASE_CONTROL} aria-label="Message affiché" placeholder="Ex. : Mot de passe incorrect." value={draft.message ?? ""} onChange={(event) => setDraft({ ...draft, message: event.target.value })} /></div>}
          <div className="flex justify-end gap-1">
            <button type="button" className="btn-ghost btn-sm" onClick={() => setDraft(null)}>Annuler</button>
            <button type="submit" className="btn-soft btn-sm" disabled={!ready}>Ajouter</button>
          </div>
        </form>
      )}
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
