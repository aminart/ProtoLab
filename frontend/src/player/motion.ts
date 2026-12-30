/** Les transitions entre deux écrans, approchées de celles de Figma. */
import type { CSSProperties, ReactNode } from "react";
import type { Transition, TransitionKind } from "./types";

export const SELF = "\u0000self";

/** Where the named layers of an element are (names seen once only), and the element itself. */
export function namedRects(element: HTMLElement): Map<string, DOMRect> {
  const counts = new Map<string, number>();
  const rects = new Map<string, DOMRect>();
  element.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((item) => {
    const name = item.dataset.plName ?? "";
    if (!name) return;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    rects.set(name, item.getBoundingClientRect());
  });
  for (const [name, count] of counts) if (count > 1) rects.delete(name);
  rects.set(SELF, element.getBoundingClientRect());
  return rects;
}

/** Moves and resizes an element from where it was to where it is now. */
export function flipMove(element: HTMLElement, from: DOMRect, scale: number, duration: number, easing?: string): void {
  const to = element.getBoundingClientRect();
  if (!to.width || !to.height || typeof element.animate !== "function") return;
  const dx = (from.left - to.left) / scale;
  const dy = (from.top - to.top) / scale;
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
  element.animate(
    [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
    { duration, easing: easing ?? "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}

/** The transitions set in ProtoLab, as Figma transitions. Back: the other way. */
export function appTransition(kind: TransitionKind | undefined, backwards = false): Transition | null {
  if (kind === "fade") return { type: "DISSOLVE", direction: "", duration: 220 };
  if (kind === "slide") return { type: backwards ? "SLIDE_OUT" : "SLIDE_IN", direction: backwards ? "RIGHT" : "LEFT", duration: 340, easing: "cubic-bezier(.32,.72,0,1)" };
  if (kind === "smart") return { type: "SMART_ANIMATE", direction: "", duration: 420 };
  return null;
}

/** Layer names that mean nothing (Frame 12, Rectangle): not used to pair layers across screens. */
export const GENERIC_NAME = /^(frame|group|groupe|rectangle|vector|ellipse|line|text|auto layout|container)\s*\d*$/i;

/** Figma transitions, approximated: dissolve, and the screen coming in from a side. */
export function animation(transition: Transition | null | undefined): CSSProperties | undefined {
  if (!transition || transition.type === "INSTANT") return undefined;
  // Smart animation: the shared layers move (see useLayoutEffect); the rest fades in quickly.
  if (transition.type === "SMART_ANIMATE") return { animation: "pl-fade 200ms ease-out both" };
  const duration = Math.max(80, Math.min(transition.duration || 300, 1500));
  const moving = /MOVE|PUSH|SLIDE/.test(transition.type) && !/OUT/.test(transition.type);
  const name = moving ? { LEFT: "pl-in-left", RIGHT: "pl-in-right", TOP: "pl-in-up", BOTTOM: "pl-in-down" }[transition.direction] ?? "pl-fade" : "pl-fade";
  return { animation: `${name} ${duration}ms ${transition.easing ?? "cubic-bezier(.2,.7,.3,1)"} both` };
}

const DIRECTIONS: Record<string, [number, number]> = { LEFT: [-1, 0], RIGHT: [1, 0], TOP: [0, -1], BOTTOM: [0, 1] };
export const motionTime = (transition: Transition) => (transition.type === "SMART_ANIMATE" ? 200 : Math.max(80, Math.min(transition.duration || 300, 1500)));

/** From one screen to the next, both move as in Figma: how far each travels, in % of the screen, and whether
 * the one that leaves goes away over the other (« Retour »). */
export function crossing(transition: Transition): { enter: CSSProperties; leave: CSSProperties; leavesOver: boolean } {
  const way = DIRECTIONS[transition.direction];
  const [enter, leave] = (way && { MOVE_IN: [100, 0], SLIDE_IN: [100, 30], PUSH: [100, 100], MOVE_OUT: [0, 100], SLIDE_OUT: [30, 100] }[transition.type]) || [0, 0];
  if (!way || (!enter && !leave)) return { enter: animation({ ...transition, direction: "" })!, leave: {}, leavesOver: false };
  const timing = `${motionTime(transition)}ms ${transition.easing ?? "cubic-bezier(.2,.7,.3,1)"} both`;
  const shift = (amount: number) => ({ "--pl-x": `${way[0] * amount}%`, "--pl-y": `${way[1] * amount}%` });
  return {
    enter: { ...shift(-enter), animation: `pl-enter ${timing}` } as CSSProperties,
    leave: { ...shift(leave), animation: `pl-exit ${timing}` } as CSSProperties,
    leavesOver: /OUT/.test(transition.type),
  };
}

/** A bar that follows its screen travels as far as it: the width of the screen, not its own. */
export function barMotion(style: CSSProperties, bar: Bar): CSSProperties {
  const { "--pl-x": x, "--pl-y": y } = style as Record<string, string | undefined>;
  if (!x) return style;
  const [across, down] = [parseFloat(x) / 100, parseFloat(y ?? "0") / 100];
  return { ...style, "--pl-x": `calc(${across} * (${bar.style.width} + 2 * ${bar.style.left}))`, "--pl-y": `${down * 1000}px` } as CSSProperties;
}

/** A bar that stays in place while the screen scrolls, drawn beside the screen. */
export interface Bar { key: string; name: string; bottom: boolean; height: string; style: CSSProperties; node: ReactNode }
