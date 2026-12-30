/**
 * États des composants : le lecteur remplace une instance par une autre variante de son jeu de
 * composants (Hover, Focus, Error, Disabled, Checked…), prise dans la bibliothèque, en gardant le
 * contenu de l'instance (libellés, textes) d'après le nom des calques, comme Figma.
 */
import type { PNode, Variant } from "./types";

export type InteractionState = "hover" | "focus" | "error" | "disabled";

const STATE_PROPS = ["state", "etat", "status", "statut", "interaction", "mode"];
const CANDIDATES: Record<InteractionState, string[]> = {
  hover: ["hover", "hovered", "survol", "survole", "over"],
  focus: ["focus", "focused", "focusvisible", "actif", "active"],
  error: ["error", "erreur", "invalid", "invalide", "danger", "ko", "negative"],
  disabled: ["disabled", "desactive", "inactive", "inactif", "disable"],
};
const CHECK_PROPS = ["checked", "coche", "selected", "selectionne", "value", "valeur", "on", "toggle", "active", "state", "etat"];
const TRUTHY = ["true", "on", "oui", "yes", "checked", "coche", "selected", "selectionne", "1"];
const FALSY = ["false", "off", "non", "no", "unchecked", "default", "0", "nonselectionne", "unselected"];
const SIZE_KEYS = ["position", "left", "top", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "flex", "flexShrink", "alignSelf"];
const HELPER = /helper|erreur|error|message|hint|aide|description|assistive/i;

export function norm(value: string): string {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function sameProps(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].map(norm));
  const na = Object.fromEntries(Object.entries(a).map(([k, v]) => [norm(k), norm(v)]));
  const nb = Object.fromEntries(Object.entries(b).map(([k, v]) => [norm(k), norm(v)]));
  for (const key of keys) if (na[key] !== nb[key]) return false;
  return true;
}

/** Value of `prop` among the variants that matches one of `candidates`. */
function valueIn(variants: Variant[], prop: string, candidates: string[]): string | undefined {
  for (const variant of variants) {
    const value = variant.props[prop];
    if (value !== undefined && candidates.includes(norm(value))) return value;
  }
  return undefined;
}

/** Props of the variant to show for an instance with these props, in this state, checked or not. */
export function targetProps(variants: Variant[], props: Record<string, string>, state: InteractionState | null, checked: boolean | null): Record<string, string> | null {
  const target = { ...props };
  let changed = false;
  const keys = Object.keys(props);
  if (checked !== null) {
    const ordered = [...keys].sort((a, b) => CHECK_PROPS.indexOf(norm(a)) - CHECK_PROPS.indexOf(norm(b)));
    for (const key of ordered) {
      if (!CHECK_PROPS.includes(norm(key))) continue;
      const value = valueIn(variants, key, checked ? TRUTHY : FALSY);
      if (value !== undefined) {
        changed ||= norm(value) !== norm(props[key]);
        target[key] = value;
        break;
      }
    }
  }
  if (state) {
    const preferred = keys.filter((key) => STATE_PROPS.includes(norm(key)));
    for (const key of [...preferred, ...keys.filter((key) => !preferred.includes(key))]) {
      const value = valueIn(variants, key, CANDIDATES[state]);
      if (value !== undefined) {
        changed ||= norm(value) !== norm(props[key]);
        target[key] = value;
        break;
      }
    }
  }
  return changed ? target : null;
}

export function findVariant(variants: Variant[] | undefined, props: Record<string, string>, state: InteractionState | null, checked: boolean | null): Variant | null {
  if (!variants?.length) return null;
  const target = targetProps(variants, props, state, checked);
  if (!target) return null;
  return variants.find((variant) => sameProps(variant.props, target)) ?? null;
}

/** Path of each layer from the root, by layer names ("Field/Placeholder"; "Item#2" for repeats). */
export function layerIndex(root: PNode): Map<string, PNode> {
  const paths = new Map<string, PNode>();
  const visit = (node: PNode, path: string) => {
    const seen = new Map<string, number>();
    for (const child of node.children ?? []) {
      const count = (seen.get(child.name) ?? 0) + 1;
      seen.set(child.name, count);
      const childPath = `${path}/${child.name}${count > 1 ? `#${count}` : ""}`;
      paths.set(childPath, child);
      visit(child, childPath);
    }
  };
  visit(root, "");
  return paths;
}

const layerIndexHas = (node: PNode, id: string): boolean => node.id === id || (node.children ?? []).some((child) => layerIndexHas(child, id));

/**
 * The variant's layers, showing the instance's content: layers of the same name keep the
 * instance's id (so the field, the bindings and the actions still apply) and its texts. A text of
 * the variant made for a message (« Helper text », « Erreur »…) shows `message` when there is one.
 */
export function adaptVariant(variant: Variant, instance: PNode, message: string | null, options: { variantHeight?: boolean } = {}): { node: PNode; usedMessage: boolean } {
  const instancePaths = layerIndex(instance);
  let usedMessage = false;
  const visit = (node: PNode, path: string, isRoot: boolean): PNode => {
    const match = isRoot ? instance : instancePaths.get(path);
    const copy: PNode = { ...node, id: match?.id ?? `${instance.id}~${node.id}` };
    if (node.type === "text") {
      if (message && !match && HELPER.test(node.name)) {
        copy.text = message;
        usedMessage = true;
      } else if (match?.type === "text") {
        copy.text = match.text;
      }
    }
    if (match?.nav && !isRoot) copy.nav = match.nav;
    if (match?.reactions && !isRoot) copy.reactions = match.reactions;
    const seen = new Map<string, number>();
    copy.children = (node.children ?? []).map((child) => {
      const count = (seen.get(child.name) ?? 0) + 1;
      seen.set(child.name, count);
      return visit(child, `${path}/${child.name}${count > 1 ? `#${count}` : ""}`, false);
    });
    return copy;
  };
  const adapted = visit(variant.tree, "", true);
  const typed = instance.input?.valueText;
  if (typed && !layerIndexHas(adapted, typed)) {
    // Without the layer one types in, the field would vanish on focus: the instance stays as it is.
    return { node: instance, usedMessage: false };
  }
  const style = { ...adapted.style };
  for (const key of SIZE_KEYS) delete style[key];
  for (const key of SIZE_KEYS) {
    // A variant chosen by a click (an accordion that opens) keeps its own height.
    if (options.variantHeight && (key === "height" || key === "minHeight" || key === "maxHeight")) {
      if (adapted.style[key] !== undefined) style[key] = key === "height" ? "auto" : adapted.style[key];
      continue;
    }
    if (instance.style[key] !== undefined) style[key] = instance.style[key];
  }
  if (instance.style.height && message) {
    // A message makes the field taller: let it grow.
    style.minHeight = instance.style.height;
    delete style.height;
  }
  return {
    node: {
      ...adapted,
      style,
      name: instance.name,
      role: instance.role,
      input: instance.input,
      nav: instance.nav,
      // The interactions of the instance; without any, those of the component (interactive components).
      reactions: instance.reactions?.length ? instance.reactions : adapted.reactions,
      component: instance.component ? { ...instance.component, props: variant.props } : undefined,
    },
    usedMessage,
  };
}
