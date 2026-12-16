/**
 * Composants réglés dans ProtoLab (backend/components.py) : la variante de chaque état, choisie une
 * fois pour toutes les instances, l'animation entre états, et les retouches d'apparence faites
 * sans repasser par Figma.
 */
import type { PNode, Style } from "./types";

export interface ComponentState {
  props?: Record<string, string> | null;
  /** Retouches par calque : "" pour le composant, "/Label", "/Icon/Vector", "/Item#2"… */
  style?: Record<string, Style>;
}

export interface ComponentSetting {
  kind: string;
  animation: "none" | "soft" | "dynamic";
  states: Record<string, ComponentState>;
  /** État personnalisé qui s'active / se désactive au clic, ou au survol. */
  click?: string;
  hover?: string;
}

export function componentKey(node: PNode): string | undefined {
  return node.component?.setKey ?? node.component?.key ?? undefined;
}

export interface Situation {
  disabled: boolean;
  error: boolean;
  pressed: boolean;
  focus: boolean;
  checked: boolean;
  hover: boolean;
}

/** Les états qui s'appliquent, du plus prioritaire au moins prioritaire. */
export function candidateStates(situation: Situation): string[] {
  const order: string[] = [];
  if (situation.disabled) order.push("disabled");
  if (situation.error) order.push("error");
  if (situation.pressed) order.push("pressed");
  if (situation.focus) order.push("focus");
  if (situation.checked) order.push("checked", "selected");
  if (situation.hover) order.push("hover");
  return order;
}

const TRANSITIONS = {
  soft: "160ms ease",
  dynamic: "280ms cubic-bezier(0.34, 1.56, 0.64, 1)",
} as const;
const ANIMATED = ["background-color", "color", "border-color", "box-shadow", "opacity", "transform", "border-radius", "fill"];

/** Path of each layer by layer names, as in variants.ts and backend/components.py. */
function walk(node: PNode, path: string, visit: (node: PNode, path: string) => PNode): PNode {
  const copy = visit(node, path);
  if (!node.children?.length) return copy;
  const seen = new Map<string, number>();
  return {
    ...copy,
    children: node.children.map((child) => {
      const count = (seen.get(child.name) ?? 0) + 1;
      seen.set(child.name, count);
      return walk(child, `${path}/${child.name}${count > 1 ? `#${count}` : ""}`, visit);
    }),
  };
}

/**
 * L'instance avec son apparence réglée dans ProtoLab : les retouches du repos, puis celles de
 * l'état affiché ; et la transition qui anime le passage d'un état à l'autre (les calques de même
 * nom gardent leur identifiant, donc leur élément, d'une variante à l'autre).
 */
export function applyLook(node: PNode, setting: ComponentSetting, state: string | null, pressedWithoutVariant: boolean): PNode {
  const rest = setting.states.rest?.style ?? {};
  const own = state && state !== "rest" ? setting.states[state]?.style ?? {} : {};
  const animated = setting.animation !== "none";
  if (!animated && !Object.keys(rest).length && !Object.keys(own).length) return node;
  const transition = animated ? ANIMATED.map((property) => `${property} ${TRANSITIONS[setting.animation as "soft" | "dynamic"]}`).join(", ") : null;
  return walk(node, "", (layer, path) => {
    const style: Style = { ...layer.style, ...(rest[path] ?? {}), ...(own[path] ?? {}) };
    if (transition) style.transition = transition;
    if (path === "" && pressedWithoutVariant && setting.animation === "dynamic") style.transform = `${style.transform ?? ""} scale(0.97)`.trim();
    return style === layer.style ? layer : { ...layer, style };
  });
}
