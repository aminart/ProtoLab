import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MoveLeft, MoveRight } from "lucide-react";
import type { FreeBlock } from "../../lib/types";
import type { PNode, Screen } from "../../player/types";
import { find, type Spot } from "./blocks";
import { findNode, findParent, nodeLabel, walk } from "./describe";
import type { Place } from "./kept";
import { labelSpot, type Spot as LabelSpot } from "./spot";

export const rootOf = (nodeId: string): string => nodeId.split("~")[0];

export interface CanvasHandle {
  /** On the preview: moves the element under the pointer. */
  onPointerDown: (event: ReactPointerEvent) => void;
  /** On the preview: writes over the text under the pointer. */
  onDoubleClick: (event: React.MouseEvent) => void;
  /** From the palette: a new block follows the pointer until it is dropped on the screen. */
  drag: (event: ReactPointerEvent, block: FreeBlock, label: string) => void;
  /** Where a block goes without being dropped: in the selected group, else after the selected element, else at the end. */
  spotAfter: (selected: string | null) => Spot | null;
  /** Where an element is, in its layer. */
  boxOf: (id: string) => { x: number; y: number; width: number } | null;
}

/** Height of the button « Relier à un écran ». */
const HANDLE = 30;

/** Width of the words of the label, before it is drawn. */
let ruler: CanvasRenderingContext2D | null = null;
function widthOf(text: string): number {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return text.length * 7;
  ruler.font = `500 12px ${window.getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(ruler.measureText(text).width);
}

type Box = { left: number; top: number; width: number; height: number };
interface Writing { id: string; text: string; box: Box; style: CSSProperties }

const inFlow = (node: PNode): boolean => node.style.display === "flex";
const isRow = (node: PNode): boolean => (node.style.flexDirection ?? "row").startsWith("row");

/** The click that ends a drag selects nothing. */
function swallowClick(): void {
  const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

/** Follows the pointer until it is lifted. « end » receives false when the drag is given up (Escape). */
function follow(move: (event: PointerEvent) => void, end: (done: boolean, event?: PointerEvent) => void): void {
  const stop = (done: boolean, event?: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", escape, true);
    end(done, event);
  };
  const up = (event: PointerEvent) => stop(true, event);
  const cancel = () => stop(false);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    stop(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", escape, true);
}

/**
 * Par-dessus l'aperçu en mode Éditer : déplacer un élément, poser un bloc venu de la palette, écrire
 * sur un texte, tirer la flèche qui relie l'élément choisi à un écran.
 */
export const CanvasLayer = forwardRef<CanvasHandle, {
  /** The preview, around the screen drawn by the player. */
  preview: RefObject<HTMLDivElement>;
  screen: Screen;
  blocks: FreeBlock[];
  /** The frame of a free screen, null for a mockup of Figma. */
  free: string | null;
  selected: string | null;
  linking: boolean;
  /** Where the selected element leads: the name of the screen. */
  leadsTo: string | null;
  /** What its click shows on that screen: « Jour et Heure ». */
  brings: string | null;
  /** The screens where the value it shows is chosen. */
  givers: Place[];
  onOpen: (screen: string, node: string) => void;
  onSelect: (id: string) => void;
  /** A new block, or a block that changes place. */
  onPut: (block: FreeBlock, spot: Spot, created: boolean) => void;
  /** A block placed freely, dragged elsewhere. */
  onShift: (id: string, x: number, y: number) => void;
  /** A layer of Figma that changes place among its siblings. */
  onReorder: (id: string, after: string | null) => void;
  onWrite: (id: string, text: string) => void;
  /** The arrow: pulled (true), then left on a screen, or on nothing. */
  onLinking: (open: boolean) => void;
  onOver: (target: string | null) => void;
  onLink: (target: string) => void;
}>(function CanvasLayer({ preview, screen, blocks, free, selected, linking, leadsTo, brings, givers, onOpen, onSelect, onPut, onShift, onReorder, onWrite, onLinking, onOver, onLink }, ref) {
  const [line, setLine] = useState<Box | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);
  const [arrow, setArrow] = useState<{ from: [number, number]; to: [number, number] } | null>(null);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [handle, setHandle] = useState<LabelSpot | null>(null);
  const root = screen.root;

  const elementOf = useCallback((id: string): HTMLElement | null => preview.current?.querySelector<HTMLElement>(`.pl-root [data-pl-id="${CSS.escape(id)}"]`) ?? null, [preview]);
  /** The box of an element, from the corner of the preview. */
  const within = useCallback((rect: DOMRect): Box => {
    const origin = preview.current!.getBoundingClientRect();
    return { left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height };
  }, [preview]);
  const scaleOf = (element: HTMLElement): number => (element.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth : 1);

  /** Layers one can put a block in: the screen, the groups, and the plain frames of Figma. */
  const holds = (node: PNode): boolean => {
    if (node === root) return true;
    if (find(blocks, node.id)) return find(blocks, node.id)!.kind === "box";
    if (free || rootOf(node.id) !== node.id || node.layout_copy) return false;
    return node.type === "box" && !node.component && !node.react && !node.role && !node.image && !screen.behaviors.lists?.[node.id] && (node.children?.length ?? 0) > 0;
  };

  /** Where a block would land under the pointer: the deepest layer there, before or after its nearest child. */
  const landing = (x: number, y: number, moving: string | null, only: PNode | null = null): { spot: Spot; line: Box } | null => {
    if (!root) return null;
    const area = elementOf(root.id)?.getBoundingClientRect();
    const contains = (rect: DOMRect | undefined) => Boolean(rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
    if (!area || (!only && !contains(area))) return null;
    let container = only ?? root;
    while (!only) {
      const inner: PNode | undefined = [...(container.children ?? [])].reverse().find((child) => child.id !== moving && holds(child) && contains(elementOf(child.id)?.getBoundingClientRect()));
      if (!inner) break;
      container = inner;
    }
    const element = elementOf(container.id);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    const children = container.children ?? [];
    if (!inFlow(container)) {
      const scale = scaleOf(element);
      const spot = { container: container.id, after: [...children].reverse().find((child) => child.id !== moving)?.id ?? null, x: Math.max(0, Math.round((x - box.left) / scale)), y: Math.max(0, Math.round((y - box.top) / scale)) };
      return { spot, line: { ...within(new DOMRect(x, y, 60, 3)) } };
    }
    const row = isRow(container);
    const items = children.flatMap((child, index) => {
      const rect = child.id !== moving && child.style.position !== "absolute" ? elementOf(child.id)?.getBoundingClientRect() : undefined;
      return rect && (rect.width || rect.height) ? [{ index, rect }] : [];
    });
    // In a row that wraps, the line under the pointer first.
    const next = items.find(({ rect }) => (row ? y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2) : y < rect.top + rect.height / 2));
    const last = items[items.length - 1];
    const at = next ? next.index : last ? last.index + 1 : 0;
    const before = children.slice(0, at).reverse().find((child) => child.id !== moving);
    const beside = next?.rect ?? last?.rect ?? box;
    const edge = next ? (row ? next.rect.left : next.rect.top) - 4 : last ? (row ? last.rect.right : last.rect.bottom) + 1 : (row ? box.left : box.top) + 4;
    return {
      spot: { container: container.id, after: before?.id ?? null },
      line: within(row ? new DOMRect(edge, beside.top, 3, Math.max(beside.height, 16)) : new DOMRect(beside.left, edge, Math.max(beside.width, 40), 3)),
    };
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch" || !root) return;
    const hit = (event.target as HTMLElement).closest<HTMLElement>("[data-pl-id]");
    if (!hit || !hit.closest(".pl-root")) return;
    const block = find(blocks, rootOf(hit.dataset.plId!));
    // A layer of Figma changes place among its siblings; a block goes anywhere.
    const id = block?.id ?? (free ? null : hit.dataset.plTarget ?? null);
    const parent = id ? findParent(root, id) : null;
    const element = id ? elementOf(id) : null;
    if (!id || !element || !parent || (!block && (!inFlow(parent) || findNode(root, id)?.style.position === "absolute"))) return;
    const start = { x: event.clientX, y: event.clientY };
    const scale = scaleOf(element);
    const floating = block?.x !== undefined;
    const opacity = element.style.opacity;
    let active = false;
    let spot: Spot | null = null;
    let delta = { x: 0, y: 0 };
    follow((moved) => {
      if (!active) {
        if (Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < 5) return;
        active = true;
        onSelect(id);
        if (!floating) element.style.opacity = "0.4";
      }
      if (floating) {
        delta = { x: Math.round((moved.clientX - start.x) / scale), y: Math.round((moved.clientY - start.y) / scale) };
        element.style.transform = `translate(${delta.x}px, ${delta.y}px)`;
        return;
      }
      const found = landing(moved.clientX, moved.clientY, id, block ? null : parent);
      spot = found?.spot ?? null;
      setLine(found?.line ?? null);
    }, (done) => {
      setLine(null);
      element.style.opacity = opacity;
      element.style.transform = "";
      if (!active) return;
      swallowClick();
      if (!done) return;
      if (floating && block) {
        const x = (block.x ?? 0) + delta.x;
        const y = (block.y ?? 0) + delta.y;
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
        onShift(id, x, y);
        return;
      }
      if (!spot) return;
      const siblings = (parent.children ?? []).map((child) => child.id);
      const same = spot.container === parent.id && spot.after === (siblings[siblings.indexOf(id) - 1] ?? null);
      if (same) return;
      if (block) onPut(block, spot, false);
      else onReorder(id, spot.after);
    });
  };

  const drag = (event: ReactPointerEvent, block: FreeBlock, label: string) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const start = { x: event.clientX, y: event.clientY };
    let active = false;
    let spot: Spot | null = null;
    follow((moved) => {
      if (!active && Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < 5) return;
      active = true;
      const found = landing(moved.clientX, moved.clientY, null);
      spot = found?.spot ?? null;
      setLine(found?.line ?? null);
      setGhost({ x: moved.clientX, y: moved.clientY, label });
    }, (done) => {
      setLine(null);
      setGhost(null);
      if (!active) return;
      swallowClick();
      if (done && spot) onPut(block, spot, true);
    });
  };

  const spotAfter = (from: string | null): Spot | null => {
    if (!root) return null;
    const node = findNode(root, from);
    let container: PNode = root;
    let after: string | null = [...(root.children ?? [])].pop()?.id ?? null;
    if (node && node !== root) {
      if (find(blocks, node.id)?.kind === "box") return { container: node.id, after: [...(node.children ?? [])].pop()?.id ?? null };
      // The closest layer around it that takes blocks.
      let child = node;
      let parent = findParent(root, node.id);
      while (parent && !holds(parent)) {
        child = parent;
        parent = findParent(root, parent.id);
      }
      if (parent) {
        container = parent;
        after = child.id;
      }
    }
    if (inFlow(container)) return { container: container.id, after };
    // Without auto layout: under the element, or under everything.
    const around = elementOf(container.id);
    if (!around) return { container: container.id, after, x: 24, y: 24 };
    const box = around.getBoundingClientRect();
    const scale = scaleOf(around);
    const rects = (container.children ?? []).filter((child) => container !== root || !node || node === root || child.id === after).flatMap((child) => elementOf(child.id)?.getBoundingClientRect() ?? []);
    const bottom = Math.max(box.top, ...rects.map((rect) => rect.bottom));
    const left = rects.length ? Math.min(...rects.map((rect) => rect.left)) : box.left + 24 * scale;
    return { container: container.id, after, x: Math.max(0, Math.round((left - box.left) / scale)), y: Math.max(0, Math.min(Math.round((bottom - box.top) / scale) + 12, Math.round(box.height / scale) - 40)) };
  };

  const onDoubleClick = (event: React.MouseEvent) => {
    const hit = (event.target as HTMLElement).closest<HTMLElement>("[data-pl-id]");
    const node = findNode(root, hit?.dataset.plId);
    if (!node || node === root) return;
    // The text itself, or the only text of a button clicked beside its label.
    const texts: PNode[] = [];
    walk(node, (item) => { if (item.type === "text") texts.push(item); });
    const text = texts.length === 1 ? texts[0] : null;
    const element = text ? elementOf(text.id) : null;
    if (!text || !element) return;
    const box = within(element.getBoundingClientRect());
    const css = window.getComputedStyle(element);
    const scale = scaleOf(element);
    const value = text.text ?? "";
    setWriting({
      id: text.id, text: value,
      box: { left: Math.max(0, box.left - 6), top: Math.max(0, box.top - 4), width: Math.max(box.width + 12, 140), height: box.height + 8 },
      style: { fontFamily: css.fontFamily, fontWeight: css.fontWeight, fontSize: Math.max(12, parseFloat(css.fontSize) * scale), lineHeight: css.lineHeight === "normal" ? undefined : `${Math.max(16, parseFloat(css.lineHeight) * scale)}px`, textAlign: css.textAlign as CSSProperties["textAlign"] },
    });
  };

  useImperativeHandle(ref, () => ({
    onPointerDown, onDoubleClick, drag, spotAfter,
    boxOf: (id) => {
      const element = elementOf(id);
      return element ? { x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth } : null;
    },
  }));

  /** What the label must not hide: the other texts, buttons, fields and pictures. */
  const others = useCallback((id: string): DOMRect[] => {
    const rects: DOMRect[] = [];
    const chosen = elementOf(id);
    if (root) walk(root, (node) => {
      const control = node.role === "button" || node.role === "input" || Boolean(node.nav || node.reactions?.length);
      if (node.type !== "text" && !node.image && !control) return;
      const element = elementOf(node.id);
      if (!element || !chosen || element.contains(chosen) || (chosen.contains(element) && node.type !== "text")) return;
      if (node.type !== "text") {
        const rect = element.getBoundingClientRect();
        // A large card that one can click may be covered in part: its texts count on their own.
        if (rect.height <= 3 * HANDLE) rects.push(rect);
        return;
      }
      // The letters, not the box, often wider.
      const letters = document.createRange();
      letters.selectNodeContents(element);
      rects.push(letters.getBoundingClientRect());
    });
    return rects;
  }, [root, elementOf]);

  // The arrow stays on the right edge of the selected element, whatever moves it.
  const placed = useRef<LabelSpot | null>(null);
  // A text filled by a click elsewhere: where from, rather than a link it rarely has.
  const source = !leadsTo && givers.length ? givers[0] : null;
  const label = source ? `Vient de « ${source.name} »${givers.length > 1 ? ` et ${givers.length - 1} autre${givers.length > 2 ? "s" : ""}` : ""}`
    : leadsTo ? `Vers « ${leadsTo} »${brings ? `, avec ${brings}` : ""}` : "Relier à un écran";
  const telling = Boolean(source || brings);
  const place = useCallback(() => {
    // One types in a field: a click that leaves the screen would be in the way.
    const field = findNode(root, selected)?.role === "input";
    const element = selected && selected !== root?.id && !field ? elementOf(selected) : null;
    const around = preview.current;
    const outside = around?.parentElement;
    let next: LabelSpot | null = null;
    if (element && around && outside) {
      const box = element.getBoundingClientRect();
      const screenBox = around.getBoundingClientRect();
      const origin = outside.getBoundingClientRect();
      const width = Math.min(320, widthOf(label) + 48);
      const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
      // Beside the screen, level with the element; without room, or with something in between, under it.
      const beside = screenBox.right + 10 + width <= origin.right && screenBox.right - box.right < 60;
      const spot: LabelSpot = beside
        ? { left: screenBox.right + 10, top: within(box.top + box.height / 2 - HANDLE / 2, screenBox.top + 4, screenBox.bottom - HANDLE - 4) }
        : labelSpot(box, { width, height: HANDLE }, screenBox, others(selected!), telling);
      next = { ...spot, left: spot.left - origin.left, top: spot.top - origin.top, line: spot.line && { ...spot.line, left: spot.line.left - origin.left, top: spot.line.top - origin.top } };
    }
    const last = placed.current;
    // Runs after every drawing: draws again only when the arrow really moved.
    if (next === last || (next && last && Math.abs(next.left - last.left) < 0.5 && Math.abs(next.top - last.top) < 0.5 && next.small === last.small && next.line?.height === last.line?.height)) return;
    placed.current = next;
    setHandle(next);
  }, [selected, root, elementOf, preview, others, label, telling]);
  useLayoutEffect(place);
  useEffect(() => {
    if (!preview.current) return;
    const observer = new ResizeObserver(place);
    observer.observe(preview.current);
    // Inside a screen that scrolls in its frame.
    const element = preview.current;
    element.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", place, true);
    };
  }, [place, preview]);

  const pull = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const own = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const from: [number, number] = [own.left + 16, own.top + own.height / 2];
    let active = false;
    let target: string | null = null;
    let sliding = 0;
    const timer = window.setInterval(() => { if (sliding) document.querySelector("[data-link-scroll]")?.scrollBy({ left: sliding }); }, 16);
    follow((moved) => {
      if (!active && Math.hypot(moved.clientX - from[0], moved.clientY - from[1]) < 14) return;
      if (!active) onLinking(true);
      active = true;
      setArrow({ from, to: [moved.clientX, moved.clientY] });
      target = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>("[data-link-screen]")?.dataset.linkScreen ?? null;
      onOver(target);
      // Near an end of the row of screens, it slides.
      const tray = document.querySelector("[data-link-scroll]")?.getBoundingClientRect();
      const inside = tray && moved.clientY >= tray.top && moved.clientY <= tray.bottom;
      sliding = !inside ? 0 : moved.clientX > tray.right - 60 ? 10 : moved.clientX < tray.left + 60 ? -10 : 0;
    }, (done) => {
      window.clearInterval(timer);
      setArrow(null);
      onOver(null);
      if (!active) return; // a simple click: « onClick » opens the screens
      swallowClick();
      onLinking(false);
      if (done && target) onLink(target);
    });
  };

  return (
    <>
      {line && <div className="pointer-events-none absolute z-10 rounded-full bg-[#4B5BEF]" style={line} aria-hidden />}
      {handle && !writing && !line && preview.current?.parentElement && createPortal(
        <>
        {handle.line && <span aria-hidden className="pointer-events-none absolute z-10 w-0.5 bg-[#4B5BEF]" style={handle.line} />}
        <button type="button" aria-label={label} aria-expanded={source ? undefined : linking} title={source ? `Cliquez pour voir ce qui le remplit dans « ${source.name} »` : leadsTo ? `Mène à « ${leadsTo} » : cliquez pour changer` : "Cliquez pour choisir l’écran, ou tirez la flèche jusqu’à lui"}
          className={`group absolute z-10 flex max-w-[320px] cursor-pointer touch-none items-center gap-1.5 rounded-full border-2 border-[#FFFFFF] bg-[#4B5BEF] ${handle.small ? "px-1.5" : "px-2.5"} text-[12px] font-medium text-[#FFFFFF] shadow-md`}
          style={{ left: handle.left, top: handle.top, height: HANDLE }} onPointerDown={source ? undefined : pull} onClick={(event) => { event.stopPropagation(); if (source) onOpen(source.screen, source.node); else onLinking(!linking); }}>
          {source ? <MoveLeft className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <MoveRight className="h-3.5 w-3.5 shrink-0" aria-hidden />}
          <span className={`truncate ${handle.small ? "hidden group-hover:inline group-focus-visible:inline" : ""}`}>{label}</span>
        </button>
        </>, preview.current.parentElement)}
      {writing && <Writer key={writing.id} writing={writing} onEnd={(text) => {
        setWriting(null);
        if (text !== null && text !== writing.text) onWrite(writing.id, text);
      }} />}
      {ghost && <div className="pointer-events-none fixed z-50 rounded-lg border border-accent bg-surface px-3 py-1.5 text-[13px] font-medium text-ink shadow-lg" style={{ left: ghost.x + 12, top: ghost.y + 12 }} aria-hidden>{ghost.label}</div>}
      {arrow && (
        <svg className="pointer-events-none fixed inset-0 z-50 h-screen w-screen" aria-hidden>
          <defs><marker id="link-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#4B5BEF" /></marker></defs>
          <path d={curve(arrow.from, arrow.to)} fill="none" stroke="#4B5BEF" strokeWidth="2.5" markerEnd="url(#link-arrow)" />
        </svg>
      )}
    </>
  );
});

function curve([x1, y1]: [number, number], [x2, y2]: [number, number]): string {
  const bend = Math.max(30, Math.abs(x2 - x1) / 2);
  return `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - (x2 > x1 ? bend : -bend)} ${y2} ${x2} ${y2}`;
}

/** The text being written over the one of the screen: Enter keeps it, Escape gives it up. */
function Writer({ writing, onEnd }: { writing: Writing; onEnd: (text: string | null) => void }) {
  const [text, setText] = useState(writing.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const ended = useRef(false);
  const end = (value: string | null) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(value);
  };
  useEffect(() => field.current?.select(), []);
  useLayoutEffect(() => {
    const element = field.current!;
    element.style.height = "0px";
    element.style.height = `${Math.max(writing.box.height, element.scrollHeight + 4)}px`;
  }, [text, writing.box.height]);
  return (
    <textarea
      ref={field} autoFocus rows={1} aria-label="Texte de l’élément" value={text}
      className="absolute z-20 resize-none overflow-hidden rounded border-2 border-[#4B5BEF] bg-[#FFFFFF] px-1 py-0.5 text-[#101828] shadow-lg outline-none"
      style={{ ...writing.style, left: writing.box.left, top: writing.box.top, width: writing.box.width, maxWidth: `calc(100% - ${writing.box.left}px)` }}
      onChange={(event) => setText(event.target.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={() => end(text)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          end(text);
        } else if (event.key === "Escape") end(null);
      }}
    />
  );
}

/** The element as named to the user, for the tray. */
export const labelOf = (node: PNode | null): string => (node ? nodeLabel(node) : "l’élément");
