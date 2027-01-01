import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ArrowLeft, Minus, Plus, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { LinkIdea } from "../../lib/types";
import type { Model, PNode, Screen } from "../../player/types";
import { useToast } from "../Toasts";
import { currentTarget, findNode, findParent, nodeLabel, walk } from "./describe";
import { Thumbnail } from "./ScreenBoard";

const COLOR = "#4B5BEF";
type Point = [number, number];
interface Box { left: number; top: number; width: number; height: number }
interface MapLink {
  key: string;
  screen: string;
  node: string;
  label: string;
  /** A screen, or « back ». */
  target: string;
  /** Offered: drawn as dashes, made only when accepted. */
  offered: boolean;
  /** Added in ProtoLab: a link of Figma can be replaced, not removed. */
  removable: boolean;
}

/** The links of a screen, as they work now. */
function linksOf(screen: Screen): MapLink[] {
  const found: MapLink[] = [];
  const add = (node: PNode, target: string, removable: boolean) =>
    found.push({ key: `${screen.id}/${node.id}`, screen: screen.id, node: node.id, label: nodeLabel(node), target, offered: false, removable });
  const lists = screen.behaviors.lists ?? {};
  // A list bound to data repeats its first item: the others are not on the screen.
  const replaced = new Set<string>();
  for (const list of Object.values(lists)) for (const item of list.items) if (item !== list.template) walk(findNode(screen.root, item), (node) => replaced.add(node.id));
  walk(screen.root, (node) => {
    if (replaced.has(node.id)) return;
    const target = currentTarget(screen, node);
    if (target) add(node, target, Boolean(screen.behaviors.actions?.[node.id]));
    const list = lists[node.id];
    const item = list?.target ? findNode(screen.root, list.template) : null;
    if (item && list.target && !currentTarget(screen, item)) add(item, list.target, false);
  });
  return found;
}

/** The screens in columns, each one step further from the first; those nothing leads to come below. */
function arrange(model: Model, ideas: LinkIdea[]): { columns: string[][]; apart: string[] } {
  const screens = model.screens.filter((screen) => screen.root);
  const known = new Set(screens.map((screen) => screen.id));
  const next = new Map(screens.map((screen) => [screen.id, [...linksOf(screen).map((link) => link.target), ...ideas.filter((idea) => idea.screen === screen.id).map((idea) => idea.target)]]));
  const start = model.start && known.has(model.start) ? model.start : screens[0]?.id;
  const columns: string[][] = [];
  const seen = new Set<string>();
  let step = start ? [start] : [];
  while (step.length) {
    step.forEach((id) => seen.add(id));
    columns.push(step);
    step = [...new Set(step.flatMap((id) => next.get(id) ?? []))].filter((id) => known.has(id) && !seen.has(id));
  }
  return { columns, apart: screens.map((screen) => screen.id).filter((id) => !seen.has(id)) };
}

/** Only the screens the links offered are about, in the order of those links. */
function arrangeOffers(model: Model, ideas: LinkIdea[]): { columns: string[][]; apart: string[] } {
  const order = new Map(model.screens.map((screen, index) => [screen.id, index]));
  const links = ideas.filter((idea) => order.has(idea.screen) && order.has(idea.target));
  const concerned = [...new Set(ideas.flatMap((idea) => [idea.screen, idea.target]))].filter((id) => order.has(id)).sort((one, other) => order.get(one)! - order.get(other)!);
  const reached = new Set(links.map((idea) => idea.target));
  const columns: string[][] = [];
  const seen = new Set<string>();
  let step = concerned.filter((id) => !reached.has(id));
  // Screens that only lead to each other: the first one begins.
  while (seen.size < concerned.length) {
    if (!step.length) step = [concerned.find((id) => !seen.has(id))!];
    step.forEach((id) => seen.add(id));
    columns.push(step);
    step = [...new Set(links.filter((idea) => step.includes(idea.screen)).map((idea) => idea.target))].filter((id) => !seen.has(id));
  }
  return { columns, apart: [] };
}

function curve([x1, y1]: Point, [x2, y2]: Point, out: 1 | -1, into: 1 | -1): string {
  const bend = Math.max(36, Math.min(160, Math.abs(x2 - x1) / 2));
  return `M${x1} ${y1} C${x1 + out * bend} ${y1} ${x2 + into * bend} ${y2} ${x2} ${y2}`;
}

/**
 * Tous les écrans côte à côte et leurs liens, en flèches. On tire une flèche d'un élément jusqu'à un
 * écran, ou on clique l'un puis l'autre. Les liens proposés après un import sont en pointillé, et seuls
 * au départ : ceux qui marchent déjà s'ajoutent à la demande.
 */
export function LinkMap({ projectId, model, ideas, tools, panel, onChanged, onAccepted, onClose }: {
  projectId: string;
  model: Model;
  ideas: LinkIdea[];
  /** More buttons in the bar: what is left to fix before a test. */
  tools?: ReactNode;
  /** What one of them opened, above the screens. */
  panel?: ReactNode;
  /** A link was added or removed. */
  onChanged: () => Promise<void> | void;
  /** The links offered were added. */
  onAccepted: () => Promise<void> | void;
  onClose: () => void;
}) {
  const toast = useToast();
  const scroller = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const [dropped, setDropped] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<{ screen: string; node: string } | null>(null);
  const [near, setNear] = useState<string | null>(null);
  const [from, setFrom] = useState<{ screen: string; node: string } | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, redraw] = useState(0);
  // The links offered alone, until one asks for the others.
  const [alone, setAlone] = useState(ideas.length > 0);
  // Placed once: the screens do not move while one links them.
  const atStart = useRef({ model, ideas }).current;
  const placed = useMemo(() => (alone ? arrangeOffers : arrange)(atStart.model, atStart.ideas), [alone, atStart]);
  const before = useMemo(() => new Set(atStart.model.screens.filter((screen) => screen.root).flatMap(linksOf).map((link) => link.key)), [atStart]);
  // Drawn at once, while it is saved.
  const [underway, setUnderway] = useState<MapLink | null>(null);

  const screens = useMemo(() => new Map(model.screens.map((screen) => [screen.id, screen])), [model]);
  const made = useMemo(() => model.screens.filter((screen) => screen.root).flatMap(linksOf), [model]);
  const existing = made.filter((link) => before.has(link.key)).length;
  const links = useMemo(() => {
    const taken = new Set(made.map((link) => link.key));
    const offered = ideas.map((idea): MapLink => ({ key: `${idea.screen}/${idea.node}`, screen: idea.screen, node: idea.node, label: idea.label, target: idea.target, offered: true, removable: true }));
    if (underway) taken.add(underway.key);
    return [...made.filter((link) => link.key !== underway?.key && (!alone || !before.has(link.key))), ...(underway ? [underway] : []), ...offered.filter((link) => !taken.has(link.key) && !dropped.has(link.key) && findNode(screens.get(link.screen)?.root, link.node))];
  }, [made, ideas, dropped, screens, underway, alone, before]);
  const offers = links.filter((link) => link.offered);
  // The entries of a menu lead to the same screens from everywhere: their arrows would cover the
  // others, so they show on the screen under the pointer only.
  const repeated = useMemo(() => {
    if (alone) return new Set<string>();
    const times = new Map<string, number>();
    for (const item of links) times.set(`${item.label}>${item.target}`, (times.get(`${item.label}>${item.target}`) ?? 0) + 1);
    return new Set(links.filter((item) => times.get(`${item.label}>${item.target}`)! > 2).map((item) => item.key));
  }, [links, alone]);
  const name = (id: string) => (id === "back" ? "Écran précédent" : screens.get(id)?.name ?? id);
  const widest = Math.max(...model.screens.map((screen) => screen.width), 1);
  const scale = (widest > 800 ? 0.3 : 0.52) * zoom;

  // The miniatures are drawn when they come near: the arrows follow.
  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => redraw((value) => value + 1));
    };
    const drawn = new MutationObserver((changes) => changes.some((change) => (change.target as Element).closest?.("[data-map-screen]")) && again());
    drawn.observe(element, { childList: true, subtree: true });
    const sized = new ResizeObserver(again);
    sized.observe(element);
    again();
    return () => {
      cancelAnimationFrame(frame);
      drawn.disconnect();
      sized.disconnect();
    };
  }, [zoom, model, alone]);

  const within = (rect: DOMRect): Box => {
    const origin = board.current!.getBoundingClientRect();
    return { left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height };
  };
  const cardOf = (id: string) => board.current?.querySelector<HTMLElement>(`[data-map-screen="${CSS.escape(id)}"]`) ?? null;
  const boxOf = (screen: string, node?: string): Box | null => {
    const card = cardOf(screen);
    if (!card) return null;
    const element = node ? card.querySelector<HTMLElement>(`[data-pl-id="${CSS.escape(node)}"]`) : null;
    return within((element ?? card).getBoundingClientRect());
  };

  /** What is under the pointer: the button, the card of a list, else the smallest element. */
  const hit = (screen: Screen, x: number, y: number): string | null => {
    let best: { id: string; area: number } | null = null;
    for (const element of cardOf(screen.id)?.querySelectorAll<HTMLElement>("[data-pl-target]") ?? []) {
      const rect = element.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom && (!best || area <= best.area)) best = { id: element.dataset.plTarget!, area };
    }
    const node = findNode(screen.root, best?.id);
    if (!node || node.id === screen.root?.id || node.role === "input") return null;
    if (node.role) return node.id;
    const containers = new Set((screen.groups ?? []).map((group) => group.container));
    for (let item: PNode | null = node; item && item.id !== screen.root?.id;) {
      const parent: PNode | null = findParent(screen.root, item.id);
      if (item.role === "button" || (parent && containers.has(parent.id))) return item.id;
      item = parent;
    }
    return node.id;
  };

  const link = useCallback(async (start: { screen: string; node: string }, target: string) => {
    if (target === start.screen) return;
    setBusy(true);
    const node = findNode(screens.get(start.screen)?.root, start.node);
    setUnderway({ key: `${start.screen}/${start.node}`, ...start, label: node ? nodeLabel(node) : "", target, offered: false, removable: true });
    try {
      await api.acceptLinkIdeas(projectId, [{ ...start, target }]);
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setUnderway(null);
      setBusy(false);
    }
  }, [projectId, onChanged, toast, screens]);

  const remove = async (item: MapLink) => {
    setPicked(null);
    if (item.offered) return setDropped((now) => new Set(now).add(item.key));
    try {
      await api.setLink(projectId, item.screen, item.node, null);
      // Otherwise the link offered for the same element would come back.
      setDropped((now) => new Set(now).add(item.key));
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  const accept = async () => {
    setBusy(true);
    try {
      const { linked } = await api.acceptLinkIdeas(projectId, offers.map(({ screen, node, target }) => ({ screen, node, target })));
      toast("success", `${plural(linked, "lien ajouté", "liens ajoutés")}.`);
      await onAccepted();
    } catch (error) {
      toast("error", (error as Error).message);
      setBusy(false);
    }
  };

  const stopPull = useRef<(() => void) | null>(null);
  useEffect(() => () => stopPull.current?.(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (stopPull.current) stopPull.current();
      else if (from || picked) {
        setFrom(null);
        setPicked(null);
      } else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [from, picked, onClose]);

  const under = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-map-screen]")?.dataset.mapScreen ?? null;

  const press = (event: ReactPointerEvent, screen: Screen) => {
    if (event.button !== 0 || busy) return;
    const node = hit(screen, event.clientX, event.clientY);
    const waiting = from;
    const begin: Point = [event.clientX, event.clientY];
    setPicked(null);
    // With a finger, a drag scrolls: one taps the element, then the screen.
    const drags = event.pointerType !== "touch" && node !== null;
    if (drags) event.preventDefault();
    let active = false;
    let at: Point = begin;
    const timer = window.setInterval(() => {
      const area = scroller.current?.getBoundingClientRect();
      if (!active || !area) return;
      const slide = (value: number, low: number, high: number) => (value < low + 50 ? -14 : value > high - 50 ? 14 : 0);
      scroller.current!.scrollBy({ left: slide(at[0], area.left, area.right), top: slide(at[1], area.top, area.bottom) });
    }, 16);
    const place = () => {
      const origin = board.current!.getBoundingClientRect();
      setPointer([at[0] - origin.left, at[1] - origin.top]);
    };
    const move = (moved: PointerEvent) => {
      at = [moved.clientX, moved.clientY];
      if (!drags || (!active && Math.hypot(at[0] - begin[0], at[1] - begin[1]) < 6)) return;
      if (!active) setFrom({ screen: screen.id, node: node! });
      active = true;
      place();
      const target = under(...at);
      setOver(target === screen.id ? null : target);
    };
    const stop = () => {
      window.clearInterval(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      stopPull.current = null;
      setPointer(null);
      setOver(null);
      if (active) setFrom(null);
    };
    const up = (event: PointerEvent) => {
      const target = under(event.clientX, event.clientY);
      const pulled = active;
      stop();
      if (pulled) {
        if (target) void link({ screen: screen.id, node: node! }, target);
      } else if (waiting && waiting.screen !== screen.id) {
        setFrom(null);
        void link(waiting, screen.id);
      } else setFrom(node && node !== waiting?.node ? { screen: screen.id, node } : null);
    };
    stopPull.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
  };

  /** From the edge of the element that faces the other screen, to the edge of that screen. */
  const route = (item: MapLink): { path: string; start: Point } | null => {
    const source = boxOf(item.screen, item.node);
    if (!source) return null;
    const y = source.top + source.height / 2;
    const right: Point = [source.left + source.width, y];
    if (item.target === "back") return { path: "", start: right };
    const card = boxOf(item.target);
    const own = boxOf(item.screen);
    if (!card || !own) return null;
    const into = card.top + 18;
    if (card.left >= own.left + own.width) return { path: curve(right, [card.left - 2, into], 1, -1), start: right };
    if (card.left + card.width <= own.left) return { path: curve([source.left, y], [card.left + card.width + 2, into], -1, 1), start: [source.left, y] };
    return { path: curve(right, [card.left + card.width + 2, into], 1, 1), start: right };
  };
  const shown = links.filter((item) => !repeated.has(item.key) || item.screen === near || item.key === picked);
  const pulling = from && pointer ? boxOf(from.screen, from.node) : null;
  const marked = [from, from ? null : hover].filter((item): item is { screen: string; node: string } => Boolean(item));
  const label = from ? nodeLabel(findNode(screens.get(from.screen)?.root, from.node)!) : null;

  const card = (id: string) => {
    const screen = screens.get(id);
    if (!screen) return null;
    return (
      <div key={id} data-map-screen={id} className={`pointer-events-auto relative shrink-0 rounded-lg border bg-surface ${over === id ? "border-accent ring-2 ring-accent" : "border-line-strong"}`}>
        <p className="truncate border-b border-line px-2.5 py-1.5 text-[12px] font-bold text-ink" style={{ width: Math.round(screen.width * scale) }} title={screen.name}>{screen.name}</p>
        <div className="overflow-hidden rounded-b-lg bg-[#FFFFFF]"><Thumbnail model={model} screen={screen} width={Math.round(screen.width * scale)} maxHeight={Infinity} /></div>
        <div className="absolute inset-0 cursor-pointer select-none" onPointerDown={(event) => press(event, screen)}
          onPointerMove={(event) => {
            if (pointer) return;
            const node = hit(screen, event.clientX, event.clientY);
            if (node !== hover?.node || id !== hover?.screen) setHover(node ? { screen: id, node } : null);
            if (from) setOver(from.screen === id ? null : id);
          }}
          onPointerEnter={() => setNear(id)}
          onPointerLeave={() => {
            setNear(null);
            setHover(null);
            if (!pointer) setOver(null);
          }} />
      </div>
    );
  };

  return (
    <section aria-label="Relier les écrans" className="fixed inset-x-0 bottom-0 top-[61px] z-30 flex flex-col bg-surface-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[17px] font-bold text-ink">Relier les écrans</h1>
          <p className="hint" aria-live="polite">
            {from && !pointer ? `Cliquez l’écran où mène « ${label} ».` : offers.length ? "Tirez une flèche d’un élément jusqu’à un écran. En pointillé : les liens proposés." : "Tirez une flèche d’un élément jusqu’à un écran."}
          </p>
        </div>
        {tools}
        {ideas.length > 0 && existing > 0 && (
          <button type="button" className="btn-ghost btn-sm" aria-pressed={!alone} onClick={() => { setPicked(null); setFrom(null); setAlone(!alone); }}>
            {alone ? `Tous les écrans (${plural(existing, "lien existant", "liens existants")})` : "Seulement les liens proposés"}
          </button>
        )}
        <button type="button" data-map-screen="back" disabled={!from} className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-dashed px-3 text-[13px] font-medium ${over === "back" ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong text-ink-body"} ${from ? "" : "invisible"}`}
          onClick={() => {
            if (!from) return;
            setFrom(null);
            void link(from, "back");
          }}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Écran précédent
        </button>
        <div className="flex">
          <button type="button" className="nn-icon-btn" aria-label="Réduire" title="Réduire" disabled={zoom <= 0.5} onClick={() => setZoom(zoom / 1.25)}><Minus className="h-4 w-4" aria-hidden /></button>
          <button type="button" className="nn-icon-btn" aria-label="Agrandir" title="Agrandir" disabled={zoom >= 1.9} onClick={() => setZoom(zoom * 1.25)}><Plus className="h-4 w-4" aria-hidden /></button>
        </div>
        <button type="button" className="btn-ghost btn-sm" onClick={onClose}>{offers.length ? "Plus tard" : "Fermer"}</button>
        {offers.length > 0 && <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void accept()}>{`Relier et essayer (${offers.length})`}</button>}
      </div>

      {panel && <div className="max-h-[50%] shrink-0 overflow-auto border-b border-line px-5 py-3">{panel}</div>}
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
        <div ref={board} className="relative flex w-max min-w-full flex-col gap-12 p-10">
          {/* Under the screens: an arrow that crosses one does not take the clicks of its elements. */}
          <svg className="absolute inset-0 h-full w-full" aria-hidden>
            {board.current && shown.map((item) => {
              const path = route(item)?.path;
              return path ? <path key={item.key} d={path} fill="none" stroke="transparent" strokeWidth="14" className="cursor-pointer" style={{ pointerEvents: "stroke" }} onClick={() => setPicked(item.key)} /> : null;
            })}
          </svg>
          <div className="pointer-events-none flex items-start gap-24">
            {placed.columns.map((ids, index) => <div key={index} className="flex flex-col gap-10">{ids.map(card)}</div>)}
          </div>
          {placed.apart.length > 0 && (
            <div className="pointer-events-none relative">
              <h2 className="mb-3 text-[13px] font-medium text-ink-muted">Aucun lien n’y mène encore</h2>
              <div className="flex flex-wrap items-start gap-x-24 gap-y-10" style={{ maxWidth: 1600 }}>{placed.apart.map(card)}</div>
            </div>
          )}

          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            <defs><marker id="map-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={COLOR} /></marker></defs>
            {marked.map((item) => {
              const box = boxOf(item.screen, item.node);
              return box && <rect key="mark" x={box.left - 3} y={box.top - 3} width={box.width + 6} height={box.height + 6} rx="5" fill={COLOR} fillOpacity={from ? 0.16 : 0.08} stroke={COLOR} strokeWidth="2" />;
            })}
            {board.current && shown.map((item) => {
              const path = route(item)?.path;
              return path ? (
                <path key={item.key} d={path} fill="none" stroke={COLOR} strokeWidth={picked === item.key ? 3.5 : 2} strokeDasharray={item.offered ? "6 5" : undefined} opacity={near && near !== item.screen && picked !== item.key ? 0.25 : 1} markerEnd="url(#map-arrow)" />
              ) : null;
            })}
            {pulling && pointer && <path d={curve([pulling.left + pulling.width / 2, pulling.top + pulling.height / 2], pointer, pointer[0] >= pulling.left ? 1 : -1, pointer[0] >= pulling.left ? -1 : 1)} fill="none" stroke={COLOR} strokeWidth="2.5" markerEnd="url(#map-arrow)" />}
          </svg>

          {board.current && !pointer && links.map((item) => {
            const start = route(item)?.start;
            if (!start) return null;
            const open = picked === item.key;
            return (
              <div key={item.key} className={`absolute ${open ? "z-10" : ""} ${from ? "pointer-events-none" : ""}`} style={{ left: start[0], top: start[1] }}>
                <button type="button" aria-expanded={open} aria-label={`${item.offered ? "Lien proposé" : "Lien"} : ${item.label} vers ${name(item.target)}`} title={`Vers « ${name(item.target)} »`}
                  className="absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[#FFFFFF]"
                  style={item.offered ? { background: "#FFFFFF", borderColor: COLOR, color: COLOR } : { background: COLOR, borderColor: "#FFFFFF" }}
                  onClick={() => setPicked(open ? null : item.key)}>
                  {item.target === "back" && <ArrowLeft className="h-2.5 w-2.5" aria-hidden />}
                </button>
                {open && (
                  <div className="absolute left-3 top-3 flex w-max max-w-[260px] items-center gap-2 rounded-lg border border-line bg-surface py-1 pl-3 pr-1 text-[13px] text-ink shadow-lg">
                    <span className="truncate">Vers « {name(item.target)} »</span>
                    {item.removable
                      ? <button type="button" className="nn-icon-btn h-8 w-8 shrink-0" aria-label="Retirer ce lien" title="Retirer ce lien" onClick={() => void remove(item)}><X className="h-4 w-4" aria-hidden /></button>
                      : <span className="shrink-0 pr-2 text-ink-subtle">déjà dans la maquette</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
