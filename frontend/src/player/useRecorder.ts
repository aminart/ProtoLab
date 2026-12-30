/** Ce que fait le participant d’un test : écrans vus, clics utiles ou sans effet. Jamais ce qui est tapé. */
import { type MutableRefObject, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { drawnLabel, walkNodes } from "./nodes";
import type { PlayerState } from "./state";
import type { PNode, Screen } from "./types";

/** One thing seen during a user test. x and y: where in the screen, from 0 to 1. */
export interface PlayerEvent {
  type: "screen" | "click" | "miss" | "input" | "error";
  screen: string;
  overlay?: string;
  node?: string;
  label?: string;
  x?: number;
  y?: number;
}

const INTERACTIVE = ".pl-click, input, select, textarea, button, [role=button], a";

export function useRecorder({ onEvent, state, stateRef, screens, rootRef, editing, height }: {
  onEvent?: (event: PlayerEvent) => void;
  state: PlayerState;
  stateRef: MutableRefObject<PlayerState>;
  screens: Map<string, Screen>;
  rootRef: RefObject<HTMLDivElement>;
  editing: boolean;
  height: number | null;
}) {
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  /** A click that found something to press, until one knows whether the screen moved. */
  const pending = useRef<{ event: PlayerEvent; before: string; focus: Element | null; timer: number; acted: boolean } | null>(null);
  /** Everything the participant sees, to tell two moments apart. */
  const look = () => {
    const root = rootRef.current;
    return root ? [...root.children].filter((part) => !part.classList.contains("pl-leave")).map((part) => part.innerHTML).join("") + [...root.querySelectorAll<HTMLInputElement>("input, select, textarea")].map((field) => `${field.value}|${field.checked}`).join("\n") : "";
  };
  /** The click told as useful, or as without effect when the screen stayed the same. */
  const settle = (moved = false) => {
    const click = pending.current;
    if (!click) return;
    pending.current = null;
    window.clearTimeout(click.timer);
    const focus = document.activeElement;
    const typing = focus !== click.focus && Boolean(focus?.matches("input, select, textarea"));
    eventRef.current?.({ ...click.event, type: moved || click.acted || typing || look() !== click.before ? "click" : "miss" });
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  /** What happens next is told after the click that caused it. */
  const send = (event: PlayerEvent) => {
    settle(event.type === "screen" || event.type === "error");
    eventRef.current?.(event);
  };
  // Before the paint, so that a click still pending when the prototype closes is compared on the screen it was made on.
  useLayoutEffect(() => {
    // A link to a layer further down only scrolls.
    const scrolled = () => { if (pending.current) pending.current.acted = true; };
    document.addEventListener("scroll", scrolled, true);
    return () => {
      document.removeEventListener("scroll", scrolled, true);
      settleRef.current();
    };
  }, []);
  useEffect(() => {
    send({ type: "screen", screen: state.screen, ...(state.overlay ? { overlay: state.overlay } : {}) });
  }, [state.screen, state.overlay]);
  useEffect(() => {
    const id = stateRef.current.overlay ?? state.screen;
    const refused = Object.keys(state.errors[id] ?? {});
    if (!refused.length) return;
    let label = "";
    walkNodes(screens.get(id)?.root, (node) => { if (node.id === refused[0]) label = drawnLabel(node); });
    send({ type: "error", screen: id, node: refused[0], label });
  }, [state.errors]);

  /** Where the whole screen is, even when only a part of it shows on a phone. */
  const placeOf = (holder: HTMLElement, root: PNode | null | undefined) => {
    const area = rootRef.current;
    const drawn = screens.get(holder.dataset.plScreen ?? "");
    if (!area || !drawn || holder.closest("[data-overlay]")) return holder.getBoundingClientRect();
    const bar = holder.classList.contains("pl-bar");
    const frame = area.getBoundingClientRect();
    if (!height || root?.scroll) return frame;
    const tall = drawn.height * (frame.width / Math.max(area.offsetWidth, 1));
    const top = bar && holder.dataset.plSide === "bottom" ? frame.bottom - tall
      : bar ? frame.top : holder.querySelector("[data-pl-id]")?.getBoundingClientRect().top ?? frame.top;
    return new DOMRect(frame.left, top, frame.width, tall);
  };
  const placeRef = useRef<(holder: HTMLElement) => DOMRect>(() => new DOMRect());
  placeRef.current = (holder) => placeOf(holder, screens.get(holder.dataset.plScreen ?? "")?.root);
  /** User tests: where the participant clicks, and whether something answers there. */
  const recordClick = (target: EventTarget | null, point?: { x: number; y: number }, within?: PNode) => {
    if (!eventRef.current || !(target instanceof Element)) return;
    const holder = target.closest<HTMLElement>("[data-pl-screen]");
    const screen = holder?.dataset.plScreen ?? stateRef.current.screen;
    const control = target.closest<HTMLElement>(INTERACTIVE);
    const inside = control && holder?.contains(control) ? control : null;
    const id = (inside?.closest<HTMLElement>("[data-pl-id]") ?? target.closest<HTMLElement>("[data-pl-id]"))?.dataset.plId;
    let node: PNode | null = null as PNode | null;
    const root = screens.get(screen)?.root;
    if (id) walkNodes(root, (item) => { if (item.id === id) node = item; });
    // Beside everything: the name of the zone, not all the texts it holds.
    const spot = id === root?.id ? "" : node?.type === "text" ? drawnLabel(node) : node?.name ?? "";
    const box = holder && placeOf(holder, root);
    const answers = within ? true : inside ? inside.getAttribute("aria-disabled") !== "true" : !holder && Boolean(target.closest("[data-overlay]"));
    settle();
    const event: PlayerEvent = {
      type: answers ? "click" : "miss", screen, ...(within ? { node: within.id } : id ? { node: id } : {}),
      label: within ? drawnLabel(within) : holder ? (answers ? drawnLabel(node) || (inside?.getAttribute("aria-label") ?? "") : spot) : "Hors de la fenêtre ouverte",
      ...(box && point && box.width && box.height ? { x: (point.x - box.left) / box.width, y: Math.min(1, Math.max(0, (point.y - box.top) / box.height)) } : {}),
    };
    // A field takes the focus, and what a React component does inside its frame cannot be seen from here.
    const field = inside?.matches("input, select, textarea") || Boolean((inside ?? target).querySelector("iframe"));
    if (!answers || within || field) return eventRef.current(event);
    pending.current = { event, before: look(), focus: document.activeElement, acted: false, timer: window.setTimeout(() => settleRef.current(), 150) };
  };
  const recorders = onEvent && !editing ? {
    onClickCapture: (event: React.MouseEvent) => { if (event.detail > 0) recordClick(event.target, { x: event.clientX, y: event.clientY }); },
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.key !== "Enter" && event.key !== " ") || !target.matches(INTERACTIVE) || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const box = target.getBoundingClientRect();
      recordClick(target, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    },
  } : {};

  return { pending, send, recordClick, recorders, placeRef };
}
