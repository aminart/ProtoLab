/** Déplacer un élément dans une liste, ou vers une autre : à la souris et au doigt. */
import type { PNode } from "../types";
import type { Handlers, RenderContext } from "./env";
import type { WithHandlers } from "./handlers";

export function screenDrag(s: WithHandlers) {
  const { setState, editing, dropAt, setDropAt, dropRef, dragged, movers, touchDragged, behaviors, listRecords } = s;

  /** Moves a record to a place in a list of the screen: the same list (new order) or another one,
   * of the same object or not (a card moved from « À faire » to « En cours »). */
  function moveRecord(toList: string, index: number) {
    const from = dragged.current;
    dragged.current = null;
    setDropAt(null);
    const target = behaviors.lists?.[toList];
    if (!from || !target) return;
    const visible = listRecords(target).filter((record) => !(record.id === from.id && from.entity === target.entity));
    const before = visible[index];
    setState((current) => {
      const source = current.data[from.entity] ?? [];
      const moving = source.find((record) => record.id === from.id);
      if (!moving) return current;
      const data = { ...current.data, [from.entity]: source.filter((record) => record.id !== from.id) };
      const destination = [...(data[target.entity] ?? [])];
      const record = target.entity !== from.entity && destination.some((item) => item.id === moving.id) ? { ...moving, id: `${moving.id}_${Date.now().toString(36)}` } : moving;
      const at = before ? destination.findIndex((item) => item.id === before.id) : -1;
      destination.splice(at >= 0 ? at : destination.length, 0, record);
      return { ...current, data: { ...data, [target.entity]: destination } };
    });
  }

  const dropIndex = (event: React.DragEvent<HTMLElement>, index: number, vertical: boolean) => {
    const box = event.currentTarget.getBoundingClientRect();
    const after = vertical ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2;
    return after ? index + 1 : index;
  };

  /** Where a finger is: the item it is over (before or after it), or the list under it. */
  const dropUnder = (x: number, y: number): { list: string; index: number } | null => {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    const item = element?.closest<HTMLElement>("[data-pl-drag-list]");
    if (item) {
      const box = item.getBoundingClientRect();
      const vertical = item.dataset.plDragVertical === "1";
      const after = vertical ? y > box.top + box.height / 2 : x > box.left + box.width / 2;
      return { list: item.dataset.plDragList ?? "", index: Number(item.dataset.plDragIndex ?? 0) + (after ? 1 : 0) };
    }
    const list = element?.closest<HTMLElement>("[data-pl-drop-list]");
    return list ? { list: list.dataset.plDropList ?? "", index: Number(list.dataset.plDropCount ?? 0) } : null;
  };

  /** Drag with the finger (phones, tablets): press and hold, then move. A quick swipe still scrolls. */
  const touchDrag = (event: React.PointerEvent<HTMLElement>, entity: string, id: string, list: string) => {
    if (event.pointerType === "mouse") return;
    const element = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    let active = false;
    const blockScroll = (touch: TouchEvent) => { if (active) touch.preventDefault(); };
    const finish = (drop: boolean) => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", blockScroll);
      if (!active) return;
      element.style.transform = "";
      element.style.transition = "";
      element.style.boxShadow = "";
      element.style.pointerEvents = "";
      element.style.zIndex = "";
      touchDragged.current = true;
      window.setTimeout(() => { touchDragged.current = false; }, 400);
      const target = dropRef.current;
      dropRef.current = null;
      if (drop && target) {
        const listId = target.list;
        // The same move as with the mouse.
        movers.current.get(listId)?.(listId, target.index);
      } else {
        dragged.current = null;
        setDropAt(null);
      }
    };
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== event.pointerId) return;
      const dx = moving.clientX - start.x;
      const dy = moving.clientY - start.y;
      if (!active) {
        if (Math.hypot(dx, dy) > 8) finish(false);  // a swipe: the page scrolls
        return;
      }
      element.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
      const target = dropUnder(moving.clientX, moving.clientY);
      dropRef.current = target;
      setDropAt((current) => (current?.list === target?.list && current?.index === target?.index ? current : target));
    };
    const up = (lifted: PointerEvent) => { if (lifted.pointerId === event.pointerId) finish(true); };
    const cancel = () => finish(false);
    const timer = window.setTimeout(() => {
      active = true;
      dragged.current = { entity, id, list };
      element.style.transition = "none";
      element.style.boxShadow = "0 12px 28px rgba(16, 24, 40, 0.25)";
      element.style.pointerEvents = "none";
      element.style.zIndex = "50";
      element.style.transform = "scale(1.03)";
      navigator.vibrate?.(15);
    }, 250);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", blockScroll, { passive: false });
  };

  /** A list item that can be dragged, and a place where another one can be dropped. */
  const itemDragHandlers = (ctx: RenderContext): Handlers => {
    const drag = ctx.record?.drag;
    if (editing || !drag || !ctx.record) return {};
    const { entity, record } = ctx.record;
    return {
      onPointerDown: ((event: React.PointerEvent<HTMLElement>) => touchDrag(event, entity, record.id, drag.list)) as Handlers[string],
      // The long press of a phone opens no menu on an item that can be dragged.
      onContextMenu: ((event: React.MouseEvent) => event.preventDefault()) as Handlers[string],
      onClickCapture: ((event: React.MouseEvent) => {
        if (touchDragged.current) {
          event.stopPropagation();
          event.preventDefault();
        }
      }) as Handlers[string],
      onDragStart: ((event: React.DragEvent) => {
        event.stopPropagation();
        dragged.current = { entity, id: record.id, list: drag.list };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", record.id);
      }) as Handlers[string],
      onDragEnd: (() => { dragged.current = null; setDropAt(null); }) as Handlers[string],
      onDragOver: ((event: React.DragEvent<HTMLElement>) => {
        if (!dragged.current) return;
        event.preventDefault();
        event.stopPropagation();
        const index = dropIndex(event, drag.index, drag.vertical);
        if (dropAt?.list !== drag.list || dropAt.index !== index) setDropAt({ list: drag.list, index });
      }) as Handlers[string],
      onDrop: ((event: React.DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        moveRecord(drag.list, dropIndex(event, drag.index, drag.vertical));
      }) as Handlers[string],
    };
  };

  /** The list itself takes a drop below its items (and an empty column of a kanban). */
  const listDropHandlers = (node: PNode, count: number): Handlers => {
    if (editing || !behaviors.lists?.[node.id]?.sortable) return {};
    return {
      onDragOver: ((event: React.DragEvent) => {
        if (!dragged.current) return;
        event.preventDefault();
        if (dropAt?.list !== node.id || dropAt.index !== count) setDropAt({ list: node.id, index: count });
      }) as Handlers[string],
      onDrop: ((event: React.DragEvent) => {
        event.preventDefault();
        moveRecord(node.id, count);
      }) as Handlers[string],
    };
  };

  for (const listId of Object.keys(behaviors.lists ?? {})) movers.current.set(listId, (toList, index) => moveRecord(toList, index));

  return { ...s, itemDragHandlers, listDropHandlers };
}

export type WithDrag = ReturnType<typeof screenDrag>;
