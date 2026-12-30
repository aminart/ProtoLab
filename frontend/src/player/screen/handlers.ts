/** Survol, pression et glissement d’un calque Figma ; carrousel à la souris. */
import type { PNode, Reaction } from "../types";
import type { Handlers } from "./env";
import type { WithTexts } from "./texts";

export function screenHandlers(s: WithTexts) {
  const { editing, dragStart, panning, runFigma, closeTemporary, screen, reactionsOf } = s;

  /** Hover, press, pointer enter / leave / down / up interactions of Figma. A variant change on hover
   * or press is drawn by the component states; the other actions run here. */
  const figmaHandlers = (node: PNode): Handlers => {
    if (editing || !node.reactions?.length) return {};
    const notOnlyChange = (reaction: Reaction) => reaction.actions.some((action) => action.kind !== "change");
    const hover = reactionsOf(node, "hover").filter(notOnlyChange);
    const press = reactionsOf(node, "press").filter(notOnlyChange);
    const enter = reactionsOf(node, "enter");
    const leave = reactionsOf(node, "leave");
    const down = reactionsOf(node, "down");
    const up = reactionsOf(node, "up");
    const run = (list: Reaction[], isTemporary = false) => {
      for (const reaction of list) {
        const start = () => runFigma(reaction.actions, node, screen.id, { temporary: isTemporary });
        if (reaction.delay && !isTemporary) window.setTimeout(start, reaction.delay);
        else start();
      }
    };
    const handlers: Handlers = {};
    const drag = reactionsOf(node, "drag");
    if (drag.length) {
      // « On drag »: a swipe of at least 24 px runs the actions (a carousel, a card swiped away).
      handlers.onPointerDown = ((event: React.PointerEvent) => { dragStart.current = { x: event.clientX, y: event.clientY, id: node.id }; }) as Handlers[string];
      handlers.onPointerUp = ((event: React.PointerEvent) => {
        const start = dragStart.current;
        dragStart.current = null;
        if (start && start.id === node.id && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 24) run(drag);
      }) as Handlers[string];
    }
    if (hover.length || enter.length) handlers.onMouseEnter = () => { run(hover, true); run(enter); };
    if (hover.length || leave.length) handlers.onMouseLeave = () => { if (hover.length) closeTemporary(); run(leave); };
    if (press.length || down.length) handlers.onMouseDown = () => { run(press, true); run(down); };
    if (press.length || up.length) handlers.onMouseUp = () => { if (press.length) closeTemporary(); run(up); };
    return handlers;
  };

  /** A carousel dragged with the mouse (on a phone, the finger already scrolls it). */
  const carouselHandlers = (node: PNode): Handlers => {
    if (editing || !node.hscroll) return {};
    const end = () => {
      const pan = panning.current;
      if (!pan) return;
      pan.el.style.scrollSnapType = pan.snap;
      pan.el.style.scrollBehavior = pan.behavior;
      window.setTimeout(() => { if (panning.current === pan) panning.current = null; }, 0);
    };
    return {
      onPointerDown: ((event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "mouse") return;
        const el = event.currentTarget;
        panning.current = { el, x: event.clientX, left: el.scrollLeft, moved: false, snap: el.style.scrollSnapType, behavior: el.style.scrollBehavior };
      }) as Handlers[string],
      onPointerMove: ((event: React.PointerEvent<HTMLElement>) => {
        const pan = panning.current;
        if (!pan || pan.el !== event.currentTarget || !(event.buttons & 1)) return;
        const dx = event.clientX - pan.x;
        if (!pan.moved && Math.abs(dx) > 4) {
          pan.moved = true;
          pan.el.style.scrollSnapType = "none";
          pan.el.style.scrollBehavior = "auto";
        }
        if (pan.moved) pan.el.scrollLeft = pan.left - dx;
      }) as Handlers[string],
      onPointerUp: end as Handlers[string],
      onPointerLeave: end as Handlers[string],
      // A drag is not a click on the card under the pointer.
      onClickCapture: ((event: React.MouseEvent) => {
        if (panning.current?.moved) {
          event.stopPropagation();
          event.preventDefault();
        }
      }) as Handlers[string],
    };
  };

  return { ...s, figmaHandlers, carouselHandlers };
}

export type WithHandlers = ReturnType<typeof screenHandlers>;
