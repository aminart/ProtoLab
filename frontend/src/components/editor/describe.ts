/** Noms et descriptions lisibles des éléments et des comportements d'un écran. */
import type { Action, Condition, FieldRule, ListBinding, PNode, Screen } from "../../player/types";

export function walk(node: PNode | null | undefined, visit: (node: PNode) => void): void {
  if (!node) return;
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function findNode(root: PNode | null | undefined, id: string | null | undefined): PNode | null {
  if (!root || !id) return null;
  let found: PNode | null = null;
  walk(root, (node) => {
    if (!found && node.id === id) found = node;
  });
  return found;
}

/** Comment un élément est désigné : son texte visible, sinon son composant, sinon son nom de calque. */
export function nodeLabel(node: PNode): string {
  if (node.role === "input" && node.input?.label) return node.input.label;
  const texts: string[] = [];
  walk(node, (child) => {
    if (child.type === "text" && child.text?.trim()) texts.push(child.text.trim());
  });
  // A container (list, group of cards): its layer name says more than all its texts.
  const joined = texts.length > 2 && !node.role ? "" : texts.join(" ");
  const label = joined || node.component?.set || node.component?.name || node.name;
  return label.length > 48 ? `${label.slice(0, 48)}…` : label;
}

/** Les noms de calques anglais les plus courants des composants, en mots de tous les jours. */
const LAYERS: Record<string, string> = {
  label: "Nom du champ", placeholder: "Texte d’exemple", value: "Valeur", title: "Titre", subtitle: "Sous-titre", heading: "Titre", description: "Description",
  text: "Texte", button: "Bouton", "helper text": "Aide", helper: "Aide", hint: "Aide", "supporting text": "Aide", error: "Message d’erreur", "error message": "Message d’erreur",
};

/** The name of a text in the settings: that of its layer, translated when it is a usual one. */
export const layerLabel = (name: string, field = true): string => {
  const known = name.trim().toLowerCase();
  return known === "label" && !field ? "Texte" : LAYERS[known] ?? name;
};

export function nodeKind(node: PNode, acts = false): string {
  if (node.role === "input") return "Champ";
  if (node.role === "button") return "Bouton";
  if (node.role === "checkbox") return "Case";
  if (node.type === "text") return "Texte";
  if (node.component) return node.component.set || node.component.name;
  if (node.type === "svg") return "Icône";
  // Drawn by hand, without a name that says it: what one clicks, with a word or two, is a button.
  if (acts || node.nav || node.change?.click || node.reactions?.some((reaction) => reaction.trigger === "click")) {
    let texts = 0;
    walk(node, (child) => { if (child.type === "text" && child.text?.trim()) texts++; });
    return texts <= 1 ? "Bouton" : "Carte cliquable";
  }
  if (node.image && !node.children?.length) return "Image";
  return "Élément";
}

export function describeAction(action: Action, names: Map<string, string>): string {
  const target = action.target ? names.get(action.target) ?? action.target : "";
  const what = {
    navigate: `relié à ${target}`,
    back: "revient à l’écran précédent",
    submit: `vérifie le formulaire${action.entity ? ` et enregistre ${action.entity}` : ""}${target ? `, puis ${target}` : ""}`,
    delete: `supprime l’élément choisi${target ? `, puis ${target}` : ""}`,
    set: `modifie l’élément choisi${target ? `, puis ${target}` : ""}`,
    toggle: `bascule vers ${Object.entries(action.props ?? {}).map(([key, value]) => `${key}=${value}`).join(", ")} et revient au clic suivant`,
    select: `passe à ${Object.entries(action.props ?? {}).map(([key, value]) => `${key}=${value}`).join(", ")}, les voisins reviennent`,
    collect: `ajoute l’élément à « ${action.into} »${target ? `, puis ${target}` : ""}`,
    step: `${Number(action.value) < 0 ? "retire" : "ajoute"} 1`,
    variable: `${action.op === "toggle" ? `bascule « ${action.variable} »` : action.op === "add" ? `ajoute ${String(action.value ?? 1)} à « ${action.variable} »` : `met « ${action.variable} » à ${String(action.value)}`}${target ? `, puis ${target}` : ""}`,
  }[action.type];
  const branches = (action.branches ?? []).map((b) => `si ${b.field} ${b.op} ${String(b.value ?? "")} → ${b.message ? `« ${b.message} »` : names.get(b.target ?? "") ?? b.target}`);
  return [what, ...branches, action.disabled_until_valid ? "désactivé tant que le formulaire est incomplet" : ""].filter(Boolean).join(" · ");
}

export function describeField(rule: FieldRule): string {
  const parts = [rule.required ? "obligatoire" : "facultatif", { text: "texte", long_text: "texte long", number: "nombre", date: "date", email: "e-mail", phone: "téléphone", select: "liste de choix" }[rule.format]];
  if (rule.min !== undefined) parts.push(`min ${rule.min}`);
  if (rule.max !== undefined) parts.push(`max ${rule.max}`);
  if (rule.min_length !== undefined) parts.push(`au moins ${rule.min_length} caractères`);
  if (rule.max_length !== undefined) parts.push(`au plus ${rule.max_length} caractères`);
  if (rule.message) parts.push(`« ${rule.message} »`);
  return parts.join(" · ");
}

export function describeList(list: ListBinding, names: Map<string, string>): string {
  const parts = [`affiche ${list.entity}`];
  if (list.target) parts.push(`clic → ${names.get(list.target) ?? list.target}`);
  if (list.search) parts.push("recherche");
  if (list.filters?.length) parts.push(`${list.filters.length} filtre${list.filters.length > 1 ? "s" : ""}`);
  if (list.sort) parts.push(`tri par ${list.sort.field}${list.sort.order === "desc" ? " décroissant" : ""}`);
  return parts.join(" · ");
}

export function describeCondition(condition: Condition, profiles: Map<string, string>): string {
  const parts: string[] = [];
  if (condition.field) parts.push(`si ${condition.entity}.${condition.field} ${condition.op} ${String(condition.value ?? "")}`.trim());
  if (condition.profiles?.length) parts.push(`pour ${condition.profiles.map((id) => profiles.get(id) ?? id).join(", ")}`);
  return `visible seulement ${parts.join(" et ")}`;
}

export interface InteractionRow {
  kind: "actions" | "fields" | "lists" | "bindings" | "visibility" | "rules" | "gestures" | "figma";
  key: string;
  label: string;
  type: string;
  description: string;
}

/** Tout ce que fait l'écran, dans l'ordre : actions, champs, listes, textes liés, liens Figma. */
export function interactions(screen: Screen, names: Map<string, string>, profiles: Map<string, string> = new Map()): InteractionRow[] {
  const rows: InteractionRow[] = [];
  const label = (id: string) => {
    const node = findNode(screen.root, id);
    return { label: node ? nodeLabel(node) : id, type: node ? nodeKind(node) : "" };
  };
  for (const [key, action] of Object.entries(screen.behaviors.actions ?? {})) rows.push({ kind: "actions", key, ...label(key), description: describeAction(action, names) });
  for (const [key, rule] of Object.entries(screen.behaviors.fields ?? {})) rows.push({ kind: "fields", key, ...label(key), description: describeField(rule) });
  for (const [key, list] of Object.entries(screen.behaviors.lists ?? {})) rows.push({ kind: "lists", key, ...label(key), description: describeList(list, names) });
  for (const [key, binding] of Object.entries(screen.behaviors.bindings ?? {})) {
    const description = binding.entity === "calcul" ? `affiche ${binding.formula}` : binding.aggregate === "count" ? `affiche le nombre de ${binding.entity}` : binding.aggregate === "sum" ? `affiche le total de ${binding.entity}.${binding.field}` : `affiche ${binding.entity}.${binding.field}`;
    rows.push({ kind: "bindings", key, ...label(key), description });
  }
  for (const [key, item] of Object.entries(screen.behaviors.rules ?? {})) rows.push({ kind: "rules", key, ...label(key), description: item.lines.join(" · ") });
  const gestures = { left: "balayé à gauche", right: "balayé à droite", hold: "appuyé longtemps" };
  for (const [key, item] of Object.entries(screen.behaviors.gestures ?? {})) {
    rows.push({ kind: "gestures", key, ...label(key), description: Object.entries(item).map(([name, does]) => `${gestures[name as keyof typeof gestures]} : ${does.type === "delete" ? "supprime la ligne" : does.type === "back" ? "revient" : `mène à ${names.get(does.target ?? "") ?? ""}`}`).join(" · ") });
  }
  for (const [key, condition] of Object.entries(screen.behaviors.visibility ?? {})) rows.push({ kind: "visibility", key, ...label(key), description: describeCondition(condition, profiles) });
  // Items of a list bound to the data are replaced by the data: only its first item (the template) counts.
  const replaced = new Set<string>();
  for (const list of Object.values(screen.behaviors.lists ?? {})) {
    for (const item of list.items) if (item !== list.template) walk(findNode(screen.root, item), (node) => replaced.add(node.id));
  }
  walk(screen.root, (node) => {
    if (replaced.has(node.id)) return;
    if (node.nav?.screen && !screen.behaviors.actions?.[node.id]) {
      rows.push({ kind: "figma", key: node.id, label: nodeLabel(node), type: nodeKind(node), description: `relié à ${names.get(node.nav.screen) ?? node.nav.screen}${node.nav.from_flow ? (node.nav.source === "flow" ? " (flow)" : " (arborescence)") : " (lien Figma)"}` });
    } else if (node.nav?.kind === "back" && !screen.behaviors.actions?.[node.id]) {
      rows.push({ kind: "figma", key: node.id, label: nodeLabel(node), type: nodeKind(node), description: "revient à l’écran précédent (lien Figma)" });
    }
  });
  return rows;
}

/** The screens an element of the screen already leads to: Figma links, links added in ProtoLab, lists. */
export function wiredTargets(screen: Screen): Set<string> {
  const targets = new Set<string>();
  walk(screen.root, (node) => {
    if (node.nav?.kind === "navigate" && node.nav.screen && !screen.behaviors.actions?.[node.id]) targets.add(node.nav.screen);
  });
  for (const action of Object.values(screen.behaviors.actions ?? {})) {
    if (action.target) targets.add(action.target);
    for (const branch of action.branches ?? []) if (branch.target) targets.add(branch.target);
  }
  for (const list of Object.values(screen.behaviors.lists ?? {})) if (list.target) targets.add(list.target);
  return targets;
}

/** Where a selected element leads now: a screen id, "back", or null. */
export function currentTarget(screen: Screen, node: PNode): string | null {
  const action = screen.behaviors.actions?.[node.id];
  if (action) return action.type === "back" ? "back" : action.target;
  if (node.nav?.kind === "back") return "back";
  return node.nav?.screen ?? null;
}

/** The tree with one layer changed; the other branches are the same objects. */
export function withNode(root: PNode, id: string, change: (node: PNode) => PNode): PNode {
  if (root.id === id) return change(root);
  let changed = false;
  const children = root.children?.map((child) => {
    const next = withNode(child, id, change);
    changed ||= next !== child;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/** The screen with this link, as it will be once saved. */
export function withLink(screen: Screen, node: string, target: string | null): Screen {
  const { [node]: last, ...actions } = screen.behaviors.actions ?? {};
  if (target) actions[node] = { ...(last?.type === "submit" && target !== "back" ? last : { entity: null }), type: target === "back" ? "back" : last?.type === "submit" ? "submit" : "navigate", target: target === "back" ? null : target };
  return { ...screen, behaviors: { ...screen.behaviors, actions } };
}

/** The parent of a layer, to reach the list a card belongs to. */
export function findParent(root: PNode | null | undefined, id: string): PNode | null {
  let found: PNode | null = null;
  walk(root, (node) => {
    if (!found && node.children?.some((child) => child.id === id)) found = node;
  });
  return found;
}
