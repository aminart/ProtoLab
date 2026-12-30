/** Les gestes d'un téléphone : balayer, appui long, tirer pour actualiser, revenir depuis le bord. */
import { useRef, useState, type MutableRefObject, type PointerEvent, type ReactNode, type TouchEvent } from "react";
import type { GestureAction, Gestures } from "./types";

const HOLD = 500;

/**
 * An element that is swiped or held. It follows the finger (or the mouse), goes on alone past a third of its
 * width, and comes back otherwise. `moved`: the tap that ends a gesture is not a click.
 */
export function swipe(gestures: Gestures, run: (does: GestureAction) => void, moved: MutableRefObject<boolean>): Record<string, unknown> {
  const ended = () => {
    moved.current = true;
    window.setTimeout(() => { moved.current = false; }, 350);
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button > 0 || (event.target as HTMLElement).closest("input, textarea, select")) return;
      const element = event.currentTarget;
      const before = { transform: element.style.transform, transition: element.style.transition };
      const start = { x: event.clientX, y: event.clientY };
      // The mockup can be shown at another scale.
      const scale = element.getBoundingClientRect().width / Math.max(element.offsetWidth, 1) || 1;
      let way: "swipe" | "other" | null = null;
      const timer = gestures.hold ? window.setTimeout(() => {
        if (way) return;
        stop();
        ended();
        navigator.vibrate?.(15);
        run(gestures.hold!);
      }, HOLD) : 0;
      const stop = () => {
        window.clearTimeout(timer);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
      };
      const settle = (x: number, then?: () => void) => {
        element.style.transition = "transform 180ms ease-out";
        element.style.transform = x ? `translateX(${x}px)` : before.transform;
        window.setTimeout(() => {
          element.style.transition = before.transition;
          element.style.transform = before.transform;
          then?.();
        }, 180);
      };
      const move = (moving: globalThis.PointerEvent) => {
        if (moving.pointerId !== event.pointerId) return;
        const [dx, dy] = [moving.clientX - start.x, moving.clientY - start.y];
        if (!way && Math.hypot(dx, dy) > 8) {
          way = Math.abs(dx) > Math.abs(dy) && (gestures.left || gestures.right) ? "swipe" : "other";
          window.clearTimeout(timer);
          if (way === "swipe") element.style.transition = "none";
        }
        // The side without a gesture resists.
        if (way === "swipe") element.style.transform = `translateX(${(dx / scale) * ((dx < 0 ? gestures.left : gestures.right) ? 1 : 0.2)}px)`;
      };
      const up = (lifted: globalThis.PointerEvent) => {
        if (lifted.pointerId !== event.pointerId) return;
        stop();
        if (way !== "swipe") return;
        ended();
        const dx = lifted.clientX - start.x;
        const does = dx < 0 ? gestures.left : gestures.right;
        const width = element.getBoundingClientRect().width;
        if (does && Math.abs(dx) > Math.min(110, width / 3)) settle(Math.sign(dx) * element.offsetWidth, () => run(does));
        else settle(0);
      };
      const cancel = () => {
        stop();
        if (way === "swipe") settle(0);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
    },
    ...(gestures.hold ? { onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault() } : {}),
    // The browser neither drags an image nor selects the text under the finger.
    onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
    onClickCapture: (event: { stopPropagation: () => void; preventDefault: () => void }) => {
      if (!moved.current) return;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}

const PULL = 64;

/** Pulled down from its top, a screen with a list is refreshed, as in any app of a phone. */
export function usePull(on: boolean, colour: string): { sign: ReactNode; handlers: (lists: boolean) => Record<string, unknown> } {
  const [turning, setTurning] = useState(false);
  const sign = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; pulled: number } | null>(null);
  const place = (element: HTMLElement, by: number, slow = false) => {
    element.style.transition = slow ? "transform 200ms ease-out" : "none";
    element.style.transform = by ? `translateY(${by}px)` : "";
    if (sign.current) {
      sign.current.style.transition = slow ? "opacity 200ms ease-out" : "none";
      sign.current.style.opacity = String(Math.min(1, by / PULL));
    }
  };
  if (!on) return { sign: null, handlers: () => ({}) };
  return {
    sign: (
      <div ref={sign} aria-hidden={!turning} role={turning ? "status" : undefined} aria-label={turning ? "Actualisation" : undefined}
        style={{ position: "absolute", top: 16, left: "50%", width: 28, height: 28, marginLeft: -14, opacity: 0, zIndex: 0, pointerEvents: "none" }}>
        <span style={{ position: "absolute", inset: 2, borderRadius: "50%", border: "3px solid rgba(102,112,133,.3)", borderTopColor: colour, animation: turning ? "pl-spin .8s linear infinite" : "none" }} />
      </div>
    ),
    handlers: (lists) => (!lists ? {} : {
      onTouchStart: (event: TouchEvent<HTMLElement>) => {
        start.current = !turning && event.touches.length === 1 && event.currentTarget.scrollTop <= 0 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, pulled: 0 } : null;
      },
      onTouchMove: (event: TouchEvent<HTMLElement>) => {
        const from = start.current;
        if (!from) return;
        const [dx, dy] = [event.touches[0].clientX - from.x, event.touches[0].clientY - from.y];
        if (event.currentTarget.scrollTop > 0 || (!from.pulled && (dy < 0 || Math.abs(dx) > Math.abs(dy)))) {
          if (Math.hypot(dx, dy) > 8) start.current = null;
          return;
        }
        // The further, the harder.
        from.pulled = Math.max(0, Math.min(110, dy * 0.5));
        place(event.currentTarget, from.pulled);
      },
      onTouchEnd: (event: TouchEvent<HTMLElement>) => {
        const from = start.current;
        const element = event.currentTarget;
        start.current = null;
        if (!from?.pulled) return;
        if (from.pulled < PULL) return place(element, 0, true);
        setTurning(true);
        place(element, 56, true);
        window.setTimeout(() => {
          setTurning(false);
          place(element, 0, true);
        }, 900);
      },
      onTouchCancel: (event: TouchEvent<HTMLElement>) => {
        if (start.current?.pulled) place(event.currentTarget, 0, true);
        start.current = null;
      },
    }),
  };
}

let edge: { x: number; y: number } | null = null;

/** From the left edge towards the right: « Retour ». */
export function edgeBack(possible: boolean, back: () => void): Record<string, unknown> {
  return {
    onTouchStartCapture: (event: TouchEvent<HTMLElement>) => {
      const touch = event.touches[0];
      edge = possible && event.touches.length === 1 && touch.clientX - event.currentTarget.getBoundingClientRect().left < 24 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEndCapture: (event: TouchEvent<HTMLElement>) => {
      const [from, touch] = [edge, event.changedTouches[0]];
      edge = null;
      if (from && touch.clientX - from.x > 70 && Math.abs(touch.clientY - from.y) < 60) back();
    },
  };
}
