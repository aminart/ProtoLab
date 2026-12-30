/** L’animation intelligente de Figma : les calques de même nom glissent de leur ancienne place à la nouvelle. */
import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { flipMove, GENERIC_NAME, namedRects, SELF } from "./motion";
import type { PlayerState } from "./state";
import type { Transition } from "./types";

export function useSmartMotion({ rootRef, state, editing }: { rootRef: RefObject<HTMLDivElement>; state: PlayerState; editing: boolean }) {
  const lastClick = useRef<HTMLElement | null>(null);
  // Smart animation: where the named layers were on the previous screen.
  const flip = useRef<{ rects: Map<string, DOMRect>; clicked: { name: string; rect: DOMRect } | null } | null>(null);
  /** Smart animation inside an instance that changes variant: where its named layers were. */
  const variantFlip = useRef<{ id: string; rects: Map<string, DOMRect>; transition: Transition } | null>(null);

  /** Where the named layers of the current screen are, for the smart animation. */
  const snapshot = useCallback(() => {
    const container = rootRef.current?.querySelector<HTMLElement>(":scope > .pl-anim");
    if (!container) return;
    const counts = new Map<string, number>();
    const rects = new Map<string, DOMRect>();
    container.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((element) => {
      const name = element.dataset.plName ?? "";
      if (!name || GENERIC_NAME.test(name)) return;
      counts.set(name, (counts.get(name) ?? 0) + 1);
      rects.set(name, element.getBoundingClientRect());
    });
    for (const [name, count] of counts) if (count > 1) rects.delete(name);
    const clicked = lastClick.current && container.contains(lastClick.current) && lastClick.current.dataset.plName
      ? { name: lastClick.current.dataset.plName, rect: lastClick.current.getBoundingClientRect() } : null;
    flip.current = { rects, clicked };
  }, []);

  // Smart animation of an instance that changed variant: its layers of the same name move and resize.
  useLayoutEffect(() => {
    const before = variantFlip.current;
    variantFlip.current = null;
    const root = rootRef.current;
    if (!before || !root || editing) return;
    const element = root.querySelector<HTMLElement>(`[data-pl-id="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(before.id) : before.id}"]`);
    if (!element) return;
    const scale = root.getBoundingClientRect().width / Math.max(root.offsetWidth, 1) || 1;
    const after = namedRects(element);
    for (const [name, from] of before.rects) {
      const target = name === SELF ? element : [...element.querySelectorAll<HTMLElement>("[data-pl-name]")].find((item) => item.dataset.plName === name);
      if (target && after.has(name)) flipMove(target, from, scale, before.transition.duration || 300, before.transition.easing);
    }
  }, [state.variants, editing]);

  // Smart animation: the layers found on both screens move and resize from where they were.
  useLayoutEffect(() => {
    const before = flip.current;
    flip.current = null;
    if (!before || state.transition?.type !== "SMART_ANIMATE" || editing) return;
    const root = rootRef.current;
    const container = root?.querySelector<HTMLElement>(":scope > .pl-anim");
    if (!root || !container) return;
    const scale = root.getBoundingClientRect().width / Math.max(root.offsetWidth, 1) || 1;
    const seen = new Map<string, HTMLElement[]>();
    container.querySelectorAll<HTMLElement>("[data-pl-name]").forEach((element) => {
      const name = element.dataset.plName ?? "";
      seen.set(name, [...(seen.get(name) ?? []), element]);
    });
    const duration = state.transition.duration || 420;
    const move = (element: HTMLElement, from: DOMRect) => {
      const to = element.getBoundingClientRect();
      if (!to.width || !to.height || typeof element.animate !== "function") return;
      const dx = (from.left - to.left) / scale;
      const dy = (from.top - to.top) / scale;
      const sx = from.width / to.width;
      const sy = from.height / to.height;
      element.animate(
        [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
        { duration, easing: state.transition?.easing ?? "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    };
    const moved = new Set<HTMLElement>();
    if (before.clicked) {
      const target = seen.get(before.clicked.name)?.[0];
      if (target) {
        move(target, before.clicked.rect);
        moved.add(target);
      }
    }
    for (const [name, rect] of before.rects) {
      const found = seen.get(name);
      if (found?.length === 1 && !moved.has(found[0]) && ![...moved].some((element) => element.contains(found[0]) || found[0].contains(element))) move(found[0], rect);
    }
  }, [state.screen, state.transition, editing]);

  return { lastClick, variantFlip, snapshot };
}
