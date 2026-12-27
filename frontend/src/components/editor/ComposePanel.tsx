import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlignHorizontalSpaceAround, ArrowDown, ArrowUp, Atom, CheckSquare, Component, Copy, Image, Minus, MousePointerClick, Plus, RectangleHorizontal, Search, Square, TextCursorInput, Trash2, Type,
} from "lucide-react";
import { api } from "../../lib/api";
import type { BlockKind, FreeBlock, FreeLayout, FreeScreen, FreeScreensView, PaletteItem, ReactComponentInfo, ReactProp } from "../../lib/types";
import { Player, ScaledFrame } from "../../player/Player";
import type { Model } from "../../player/types";
import { sameProps } from "../../player/variants";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorBoundary } from "../ErrorBoundary";
import { useToast } from "../Toasts";
import { KIND_LABEL, SIZES, childrenOf, copy, find, groups, insert, move, newBlock, patch, placeOf, remove, type Place } from "./freeBlocks";

const BASICS: [BlockKind, string, typeof Type][] = [
  ["text", "Texte", Type], ["button", "Bouton", RectangleHorizontal], ["input", "Champ", TextCursorInput], ["checkbox", "Case", CheckSquare],
  ["image", "Image", Image], ["box", "Groupe", Square], ["divider", "Séparateur", Minus], ["spacer", "Espace", AlignHorizontalSpaceAround],
];

const rootOf = (nodeId: string): string => nodeId.split("~")[0];

/**
 * Composer un écran à la taille voulue : un clic ajoute un bloc, on le glisse sur l'écran pour le
 * déplacer, et on règle ses textes, sa variante et sa taille à droite. Chaque changement est enregistré.
 */
export function ComposePanel({ projectId, freeId, model, onChanged, onDeleted, onReact }: {
  projectId: string;
  freeId: string;
  model: Model;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
  /** Opens the view where React components are imported. */
  onReact: () => void;
}) {
  const toast = useToast();
  const [view, setView] = useState<FreeScreensView | null>(null);
  const [screen, setScreen] = useState<FreeScreen | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"add" | "settings">("add");
  const [query, setQuery] = useState("");
  const [confirm, setConfirm] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const pending = useRef<{ timer: number; screen: FreeScreen } | null>(null);
  const saving = useRef(Promise.resolve());

  useEffect(() => {
    api.freeScreens(projectId).then((loaded) => {
      setView(loaded);
      setScreen(loaded.screens.find((item) => item.id === freeId) ?? null);
    }).catch((error: Error) => toast("error", error.message));
  }, [projectId, freeId, toast]);

  const flush = useCallback(() => {
    const waiting = pending.current;
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    pending.current = null;
    // One after the other, in the order they were made.
    saving.current = saving.current.then(async () => {
      try {
        await api.saveFreeScreen(projectId, waiting.screen);
        await onChanged();
      } catch (error) {
        toast("error", (error as Error).message);
      }
    });
  }, [projectId, onChanged, toast]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);

  /** Shown at once, saved a moment later: typing a text is one change, not one per letter. */
  const change = useCallback((next: FreeScreen, now = false) => {
    setScreen(next);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { screen: next, timer: window.setTimeout(() => flushRef.current(), now ? 0 : 500) };
  }, []);

  const blocks = screen?.blocks ?? [];
  const block = find(blocks, selected);
  const setBlocks = (next: FreeBlock[], now = true) => { if (screen && next !== blocks) change({ ...screen, blocks: next }, now); };

  const add = (created: FreeBlock) => {
    // In the selected group, else after the selected block, else at the end.
    const at = selected ? placeOf(blocks, selected) : null;
    const place: Place = block?.kind === "box" ? { parent: block.id, index: block.children?.length ?? 0 } : at ? { parent: at.parent, index: at.index + 1 } : { parent: null, index: blocks.length };
    setBlocks(insert(blocks, place, created));
    setSelected(created.id);
  };
  const step = (id: string, by: -1 | 1) => {
    const at = placeOf(blocks, id);
    if (!at) return;
    const to = at.index + by;
    if (to < 0 || to >= childrenOf(blocks, at.parent).length) return;
    setBlocks(move(blocks, id, { parent: at.parent, index: by > 0 ? to + 1 : to }));
  };
  const duplicate = (id: string) => {
    const at = placeOf(blocks, id);
    const original = find(blocks, id);
    if (!at || !original) return;
    const twin = copy(original);
    setBlocks(insert(blocks, { parent: at.parent, index: at.index + 1 }, twin));
    setSelected(twin.id);
  };
  const drop = (id: string) => {
    setBlocks(remove(blocks, id));
    setSelected(null);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!selected || event.ctrlKey || event.metaKey || target?.closest("input, textarea, select, button, [role=alertdialog]")) return;
      if (event.key === "Delete" || event.key === "Backspace") drop(selected);
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft") step(selected, -1);
      else if (event.key === "ArrowDown" || event.key === "ArrowRight") step(selected, 1);
      else if (event.key === "Escape") setSelected(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const elementOf = (id: string): HTMLElement | null => canvas.current?.querySelector<HTMLElement>(`[data-pl-id="${CSS.escape(id)}"]`) ?? null;

  /** Where a block would land under the pointer: the deepest group there, before or after its nearest child. */
  const landing = (x: number, y: number, moving: string): { place: Place; line: NonNullable<typeof line> } | null => {
    if (!screen || !canvas.current) return null;
    let parent: string | null = null;
    let box = elementOf(`free_${screen.id}`)?.getBoundingClientRect();
    if (!box) return null;
    const contains = (rect: DOMRect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    for (;;) {
      const inner: FreeBlock | undefined = childrenOf(blocks, parent).find((item) => {
        const rect = item.kind === "box" && item.id !== moving ? elementOf(item.id)?.getBoundingClientRect() : undefined;
        return Boolean(rect && contains(rect));
      });
      if (!inner) break;
      parent = inner.id;
      box = elementOf(inner.id)!.getBoundingClientRect();
    }
    const row = (parent === null ? screen.direction : find(blocks, parent)?.direction ?? "column") === "row";
    const items = childrenOf(blocks, parent);
    const flowing = items.map((item, index) => ({ index, rect: item.id !== moving && item.x === undefined ? elementOf(item.id)?.getBoundingClientRect() : undefined })).filter((item): item is { index: number; rect: DOMRect } => Boolean(item.rect));
    const next = flowing.find(({ rect }) => (row ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2));
    const last = flowing[flowing.length - 1];
    const origin = canvas.current.getBoundingClientRect();
    const at = next ? (row ? next.rect.left : next.rect.top) - 3 : last ? (row ? last.rect.right : last.rect.bottom) + 3 : (row ? box.left : box.top) + 4;
    const beside = next?.rect ?? last?.rect ?? box;
    return {
      place: { parent, index: next ? next.index : last ? last.index + 1 : 0 },
      line: row ? { left: at - origin.left, top: beside.top - origin.top, width: 3, height: Math.max(beside.height, 16) } : { left: beside.left - origin.left, top: at - origin.top, width: Math.max(beside.width, 40), height: 3 },
    };
  };

  /** Drag on the screen: a block placed freely follows the pointer, the others change place. */
  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const id = rootOf((event.target as HTMLElement).closest<HTMLElement>("[data-pl-id]")?.dataset.plId ?? "");
    const moving = find(blocks, id);
    const element = moving ? elementOf(id) : null;
    if (!moving || !element || !screen) return;
    const start = { x: event.clientX, y: event.clientY };
    const scale = element.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth : 1;
    const free = moving.x !== undefined;
    let active = false;
    let target: Place | null = null;
    let delta = { x: 0, y: 0 };
    const onMove = (moved: PointerEvent) => {
      if (!active && Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < 5) return;
      if (!active) {
        active = true;
        setSelected(id);
        element.style.opacity = free ? "" : "0.4";
      }
      if (free) {
        delta = { x: Math.round((moved.clientX - start.x) / scale), y: Math.round((moved.clientY - start.y) / scale) };
        element.style.transform = `translate(${delta.x}px, ${delta.y}px)`;
        return;
      }
      const found = landing(moved.clientX, moved.clientY, id);
      target = found?.place ?? null;
      setLine(found?.line ?? null);
    };
    const end = (done: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
      setLine(null);
      element.style.opacity = "";
      element.style.transform = "";
      if (!active) return;
      // The click that ends a drag selects nothing else.
      const swallow = (click: Event) => click.stopPropagation();
      canvas.current?.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => canvas.current?.removeEventListener("click", swallow, { capture: true }), 0);
      if (!done) return;
      if (free) {
        const placed = { x: (moving.x ?? 0) + delta.x, y: (moving.y ?? 0) + delta.y };
        element.style.left = `${placed.x}px`;
        element.style.top = `${placed.y}px`;
        setBlocks(patch(blocks, id, placed));
      } else if (target) setBlocks(move(blocks, id, target));
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const escape = (key: KeyboardEvent) => { if (key.key === "Escape") { key.stopPropagation(); end(false); } };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape, true);
  };

  const shown = useMemo(() => model.screens.find((item) => item.free === freeId) ?? null, [model, freeId]);
  if (!view || !screen) return <div className="flex-1 bg-surface-2 p-6 text-sm text-ink-muted">Chargement de l’écran…</div>;

  const words = query.trim().toLowerCase();
  const components = view.palette.filter((item) => item.name.toLowerCase().includes(words));
  const reacts = view.react.filter((item) => item.name.toLowerCase().includes(words));

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col gap-2 bg-surface-2 p-4 sm:p-6 lg:overflow-y-auto" onClick={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
        <div
          ref={canvas}
          className="relative mx-auto w-full select-none overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.10),0_1px_2px_rgba(16,24,40,.06)]"
          style={{ maxWidth: screen.width }}
          onPointerDown={onPointerDown}
          onDragStartCapture={(event) => { event.preventDefault(); event.stopPropagation(); }}
        >
          <ScaledFrame width={screen.width}>
            <ErrorBoundary resetKey={model.generated_at}>
              {shown ? (
                <Player key={shown.id} model={model} initialScreen={shown.id} mode="edit" selected={selected} device={shown.width < 768 ? "mobile" : "desktop"}
                  onSelect={(node) => {
                    const id = node ? rootOf(node.id) : null;
                    setSelected(id && find(blocks, id) ? id : null);
                  }} />
              ) : <p className="p-6 text-sm text-[#475467]">Cet écran est masqué du prototype : affichez-le dans la liste pour le composer.</p>}
            </ErrorBoundary>
          </ScaledFrame>
          {!blocks.length && <p className="pointer-events-none absolute inset-x-6 top-1/3 text-center text-sm text-[#475467]">Écran vide : cliquez un élément à droite pour l’ajouter.</p>}
          {line && <div className="pointer-events-none absolute rounded-full bg-[#4B5BEF]" style={line} aria-hidden />}
        </div>
        <p className="flex items-center justify-center gap-1.5 text-center text-[13px] text-ink-subtle">
          <MousePointerClick className="h-4 w-4 shrink-0" aria-hidden />
          Cliquez un bloc pour le régler, glissez-le pour le déplacer. {screen.width} × {screen.height}
        </p>
      </main>

      <aside className="flex min-h-[520px] flex-col border-t border-line bg-surface lg:h-full lg:w-[380px] lg:shrink-0 lg:border-l lg:border-t-0" aria-label="Composer l’écran">
        <div className="flex gap-1 border-b border-line px-3" role="tablist">
          {([["add", "Ajouter"], ["settings", block ? "Réglages du bloc" : "Réglages de l’écran"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
              className={`border-b-2 px-3 py-3 text-sm font-medium ${tab === value ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          {tab === "add" ? (
            <>
              <div className="grid grid-cols-4 gap-2">
                {BASICS.map(([kind, label, Icon]) => (
                  <button key={kind} type="button" className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-lg border border-line text-[12px] text-ink-body hover:border-accent hover:bg-accent-soft" onClick={() => add(newBlock(kind))}>
                    <Icon className="h-4 w-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
              <label className="relative block">
                <span className="sr-only">Chercher un composant</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
                <input className="input-area h-9 py-0 pl-8 text-[13px]" placeholder="Chercher un composant…" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
              <PaletteList title="Design system" icon={<Component className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />} items={components}
                empty="Importez votre bibliothèque ou des maquettes : leurs composants apparaîtront ici."
                onAdd={(item) => add(newBlock("component", { key: item.key, props: item.props }))} />
              <PaletteList title="Composants React" icon={<Atom className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />} items={reacts.map((item) => ({ ...item, key: item.id }))}
                empty="Aucun composant React dans ce projet." action={<button type="button" className="self-start text-[13px] font-medium text-accent hover:underline" onClick={onReact}>Importer ou écrire un composant</button>}
                onAdd={(item) => add(newBlock("react", { component: item.id, props: startProps(item) }))} />
            </>
          ) : block ? (
            <BlockSettings key={block.id} block={block} blocks={blocks} view={view}
              onChange={(update, now) => setBlocks(patch(blocks, block.id, update), now ?? false)}
              onParent={(parent) => setBlocks(move(blocks, block.id, { parent, index: childrenOf(blocks, parent).length }))}
              onStep={(by) => step(block.id, by)} onDuplicate={() => duplicate(block.id)} onDelete={() => drop(block.id)}
              onPlace={(free) => {
                if (!free) {
                  const { x: _x, y: _y, ...flowing } = block;
                  return setBlocks(blocks.map((item) => (item.id === block.id ? flowing : item)));
                }
                const own = elementOf(block.id);
                setBlocks(patch(blocks, block.id, { x: own?.offsetLeft ?? 24, y: own?.offsetTop ?? 24, ...(block.width === "fill" && own ? { width: own.offsetWidth } : {}) }));
              }} />
          ) : (
            <ScreenSettings screen={screen} onChange={change} onDelete={() => setConfirm(true)} />
          )}
          {blocks.length > 0 && (
            <section className="flex flex-col gap-1 border-t border-line pt-3">
              <h3 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Blocs de l’écran</h3>
              <Layers blocks={blocks} view={view} selected={selected} onSelect={(id) => { setSelected(id); setTab("settings"); }} />
              {selected && <button type="button" className="self-start pt-1 text-[13px] font-medium text-accent hover:underline" onClick={() => { setSelected(null); setTab("settings"); }}>Régler l’écran lui-même</button>}
            </section>
          )}
        </div>
      </aside>
      <ConfirmDialog open={confirm} title={`Supprimer « ${screen.name} » ?`} confirmLabel="Supprimer l’écran" onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          if (pending.current) window.clearTimeout(pending.current.timer);
          pending.current = null;
          try {
            await saving.current;
            await api.deleteFreeScreen(projectId, freeId);
            onDeleted();
          } catch (error) {
            toast("error", (error as Error).message);
          }
        }}>
        L’écran et ses blocs disparaissent du prototype. « Annuler » (Ctrl+Z) les fait revenir.
      </ConfirmDialog>
    </>
  );
}

/** The first values of a React component: its defaults, and something to read for its texts. */
export function startProps(item: ReactComponentInfo): Record<string, string | number | boolean> {
  const props: Record<string, string | number | boolean> = {};
  let named = false;
  for (const prop of item.props) {
    if (prop.default !== undefined) props[prop.name] = prop.default;
    else if (prop.type === "enum" && prop.required && prop.values?.length) props[prop.name] = prop.values[0];
    else if (!named && (prop.type === "string" || prop.type === "node") && (prop.required || /^(children|label|title|text)$/.test(prop.name))) {
      props[prop.name] = item.name;
      named = true;
    }
  }
  return props;
}

function PaletteList<Item extends { key: string; name: string }>({ title, icon, items, empty, action, onAdd }: { title: string; icon: ReactNode; items: Item[]; empty: string; action?: ReactNode; onAdd: (item: Item) => void }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{title}</h3>
      {items.length === 0 && <p className="hint">{empty}</p>}
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.key}>
            <button type="button" className="group flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-ink-body hover:bg-surface-3" onClick={() => onAdd(item)}>
              {icon}
              <span className="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>
              <Plus className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {action}
    </section>
  );
}

function blockName(block: FreeBlock, view: FreeScreensView): string {
  if (block.kind === "component") return view.palette.find((item) => item.key === block.key)?.name ?? "Composant introuvable";
  if (block.kind === "react") return view.react.find((item) => item.id === block.component)?.name ?? "Composant introuvable";
  return (block.text || block.label || KIND_LABEL[block.kind]).slice(0, 60);
}

function Layers({ blocks, view, selected, onSelect, depth = 0 }: { blocks: FreeBlock[]; view: FreeScreensView; selected: string | null; onSelect: (id: string) => void; depth?: number }) {
  return (
    <ul className="flex flex-col">
      {blocks.map((block) => (
        <li key={block.id}>
          <button type="button" aria-current={selected === block.id ? "true" : undefined} onClick={() => onSelect(block.id)} style={{ paddingLeft: 8 + depth * 14 }}
            className={`flex min-h-[32px] w-full items-center gap-2 rounded-lg pr-2 text-left text-[13px] ${selected === block.id ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-body hover:bg-surface-3"}`}>
            <span className="min-w-0 flex-1 truncate">{blockName(block, view)}</span>
            <span className="shrink-0 text-[11px] text-ink-subtle">{KIND_LABEL[block.kind]}</span>
          </button>
          {block.children && block.children.length > 0 && <Layers blocks={block.children} view={view} selected={selected} onSelect={onSelect} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="w-[112px] shrink-0 break-words text-ink-muted">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

const FIELD = "input-area h-9 min-h-0 py-0 text-[13px]";

/** A number typed in full, then kept: « 1 » on the way to « 120 » changes nothing. */
function NumberField({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (value: number) => void; label?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const wanted = Math.round(Number(text));
    if (!text.trim() || Number.isNaN(wanted)) return setText(String(value));
    const kept = Math.min(Math.max(wanted, min), max);
    setText(String(kept));
    if (kept !== value) onChange(kept);
  };
  return <input type="number" aria-label={label} className={FIELD} min={min} max={max} value={text} onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />;
}

function ColorField({ value, onChange, none }: { value: string | null | undefined; onChange: (value: string | null) => void; none?: string }) {
  return (
    <span className="flex items-center gap-2">
      <input type="color" className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value! : "#FFFFFF"} onChange={(event) => onChange(event.target.value.toUpperCase())} />
      <span className="min-w-0 flex-1 truncate text-ink-muted">{value ?? none ?? "Aucune"}</span>
      {none && value && <button type="button" className="text-[13px] font-medium text-accent hover:underline" onClick={() => onChange(null)}>Retirer</button>}
    </span>
  );
}

function LayoutFields({ value, onChange }: { value: FreeLayout; onChange: (update: Partial<FreeLayout>) => void }) {
  return (
    <>
      <Row label="Disposition">
        <select className={FIELD} value={value.direction} onChange={(event) => onChange({ direction: event.target.value as FreeLayout["direction"] })}>
          <option value="column">En colonne</option>
          <option value="row">En ligne</option>
        </select>
      </Row>
      <Row label="Espacement"><NumberField value={value.gap} min={0} max={400} onChange={(gap) => onChange({ gap })} /></Row>
      <Row label="Marge intérieure"><NumberField value={value.padding} min={0} max={400} onChange={(padding) => onChange({ padding })} /></Row>
      <Row label="Répartition">
        <select className={FIELD} value={value.justify} onChange={(event) => onChange({ justify: event.target.value as FreeLayout["justify"] })}>
          <option value="start">Au début</option>
          <option value="center">Au centre</option>
          <option value="end">À la fin</option>
          <option value="between">Aux extrémités</option>
        </select>
      </Row>
      <Row label={value.direction === "row" ? "Alignement vertical" : "Alignement"}>
        <select className={FIELD} value={value.align} onChange={(event) => onChange({ align: event.target.value as FreeLayout["align"] })}>
          <option value="stretch">Étiré</option>
          <option value="start">{value.direction === "row" ? "En haut" : "À gauche"}</option>
          <option value="center">Au centre</option>
          <option value="end">{value.direction === "row" ? "En bas" : "À droite"}</option>
        </select>
      </Row>
    </>
  );
}

function ScreenSettings({ screen, onChange, onDelete }: { screen: FreeScreen; onChange: (screen: FreeScreen, now?: boolean) => void; onDelete: () => void }) {
  const preset = SIZES.find(([, width, height]) => width === screen.width && height === screen.height)?.[0] ?? "";
  return (
    <section className="flex flex-col gap-3">
      <Row label="Nom"><input className={FIELD} value={screen.name} maxLength={120} onChange={(event) => onChange({ ...screen, name: event.target.value })} /></Row>
      <Row label="Format">
        <select className={FIELD} value={preset} onChange={(event) => {
          const size = SIZES.find(([name]) => name === event.target.value);
          if (size) onChange({ ...screen, width: size[1], height: size[2] }, true);
        }}>
          {!preset && <option value="">Personnalisé</option>}
          {SIZES.map(([name, width, height]) => <option key={name} value={name}>{name} · {width} × {height}</option>)}
        </select>
      </Row>
      <Row label="Largeur"><NumberField value={screen.width} min={200} max={4000} onChange={(width) => onChange({ ...screen, width }, true)} /></Row>
      <Row label="Hauteur"><NumberField value={screen.height} min={200} max={10000} onChange={(height) => onChange({ ...screen, height }, true)} /></Row>
      <Row label="Fond"><ColorField value={screen.background} onChange={(background) => onChange({ ...screen, background: background ?? "#FFFFFF" })} /></Row>
      <LayoutFields value={screen} onChange={(update) => onChange({ ...screen, ...update }, true)} />
      <button type="button" className="btn-ghost btn-sm self-start text-danger-text" onClick={onDelete}>
        <Trash2 className="h-4 w-4" aria-hidden />
        Supprimer l’écran
      </button>
    </section>
  );
}

/** One property of a React component, with the field that suits its type. */
export function PropField({ prop, value, onChange }: { prop: ReactProp; value: string | number | boolean | undefined; onChange: (value: string | number | boolean | undefined) => void }) {
  if (prop.type === "function" || prop.type === "other") return null;
  if (prop.type === "boolean") {
    return <label className="flex min-h-[32px] items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={Boolean(value ?? prop.default)} onChange={(event) => onChange(event.target.checked)} />{prop.name}</label>;
  }
  if (prop.type === "enum") {
    const values = prop.values ?? [];
    return (
      <Row label={prop.name}>
        <select className={FIELD} value={value === undefined ? "" : String(value)} onChange={(event) => onChange(values.find((item) => String(item) === event.target.value))}>
          <option value="">Par défaut{prop.default !== undefined ? ` (${prop.default})` : ""}</option>
          {values.map((item) => <option key={String(item)} value={String(item)}>{String(item)}</option>)}
        </select>
      </Row>
    );
  }
  return (
    <Row label={prop.name}>
      <input className={FIELD} type={prop.type === "number" ? "number" : "text"} value={value === undefined ? "" : String(value)} placeholder={prop.default !== undefined ? String(prop.default) : undefined}
        onChange={(event) => onChange(event.target.value === "" ? undefined : prop.type === "number" ? Number(event.target.value) : event.target.value)} />
    </Row>
  );
}

function BlockSettings({ block, blocks, view, onChange, onParent, onStep, onDuplicate, onDelete, onPlace }: {
  block: FreeBlock;
  blocks: FreeBlock[];
  view: FreeScreensView;
  /** now: saved at once (a choice), else after a pause (typing). */
  onChange: (update: Partial<FreeBlock>, now?: boolean) => void;
  onParent: (parent: string | null) => void;
  onStep: (by: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onPlace: (free: boolean) => void;
}) {
  const at = placeOf(blocks, block.id);
  const siblings = childrenOf(blocks, at?.parent ?? null);
  const boxes = groups(blocks, block.id);
  const item: PaletteItem | undefined = block.kind === "component" ? view.palette.find((entry) => entry.key === block.key) : undefined;
  const component = block.kind === "react" ? view.react.find((entry) => entry.id === block.component) : undefined;
  const width = typeof block.width === "number" ? "px" : block.width;
  const free = block.x !== undefined;
  const tool = "btn-secondary btn-sm min-h-[32px] px-2.5";

  /** A variant with this value: the one closest to the current one. */
  const chooseVariant = (name: string, value: string) => {
    if (!item) return;
    const current = { ...item.props, ...(block.props as Record<string, string>) };
    const wanted = { ...current, [name]: value };
    const matching = item.variants.filter((variant) => variant[name] === value);
    const best = matching.find((variant) => sameProps(variant, wanted)) ?? [...matching].sort((a, b) => Object.keys(b).filter((key) => b[key] === current[key]).length - Object.keys(a).filter((key) => a[key] === current[key]).length)[0];
    if (best) onChange({ props: best }, true);
  };
  const text = (label: string, key: "text" | "label" | "placeholder", long = false) => (
    <Row label={label}>
      {long ? <textarea rows={3} className="input-area text-[13px]" value={block[key] ?? ""} onChange={(event) => onChange({ [key]: event.target.value })} />
        : <input className={FIELD} value={block[key] ?? ""} onChange={(event) => onChange({ [key]: event.target.value })} />}
    </Row>
  );

  return (
    <section className="flex flex-col gap-3">
      <div>
        <p className="text-xs text-ink-subtle">{KIND_LABEL[block.kind]}</p>
        <p className="truncate text-[15px] font-bold text-ink">{blockName(block, view)}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={tool} disabled={!at || at.index === 0} onClick={() => onStep(-1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden />Monter</button>
        <button type="button" className={tool} disabled={!at || at.index === siblings.length - 1} onClick={() => onStep(1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden />Descendre</button>
        <button type="button" className={tool} onClick={onDuplicate}><Copy className="h-3.5 w-3.5" aria-hidden />Dupliquer</button>
        <button type="button" className={`${tool} text-danger-text`} onClick={onDelete}><Trash2 className="h-3.5 w-3.5" aria-hidden />Supprimer</button>
      </div>

      {block.kind === "text" && (
        <>
          {text("Texte", "text", true)}
          <Row label="Style">
            <select className={FIELD} value={block.size} onChange={(event) => onChange({ size: event.target.value as FreeBlock["size"] }, true)}>
              <option value="title">Titre</option>
              <option value="subtitle">Sous-titre</option>
              <option value="body">Texte courant</option>
              <option value="caption">Légende</option>
            </select>
          </Row>
          <Row label="Alignement">
            <select className={FIELD} value={block.align} onChange={(event) => onChange({ align: event.target.value as FreeBlock["align"] }, true)}>
              <option value="start">À gauche</option>
              <option value="center">Au centre</option>
              <option value="end">À droite</option>
            </select>
          </Row>
          <Row label="Couleur"><ColorField value={block.color} none="Celle du design system" onChange={(color) => onChange({ color })} /></Row>
        </>
      )}
      {block.kind === "button" && (
        <>
          {text("Texte", "text")}
          <Row label="Style">
            <select className={FIELD} value={block.look} onChange={(event) => onChange({ look: event.target.value as FreeBlock["look"] }, true)}>
              <option value="primary">Principal</option>
              <option value="secondary">Secondaire</option>
              <option value="link">Lien</option>
            </select>
          </Row>
        </>
      )}
      {block.kind === "input" && (
        <>
          {text("Libellé", "label")}
          {text("Exemple grisé", "placeholder")}
          <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={Boolean(block.multiline)} onChange={(event) => onChange({ multiline: event.target.checked }, true)} />Sur plusieurs lignes</label>
        </>
      )}
      {block.kind === "checkbox" && text("Libellé", "label")}
      {block.kind === "image" && <Row label="Arrondi"><NumberField value={block.radius ?? 0} min={0} max={999} onChange={(radius) => onChange({ radius }, true)} /></Row>}
      {block.kind === "box" && (
        <>
          <LayoutFields value={{ direction: block.direction ?? "column", gap: block.gap ?? 12, padding: block.padding ?? 0, align: block.align ?? "stretch", justify: block.justify ?? "start" }} onChange={(update) => onChange(update, true)} />
          <Row label="Fond"><ColorField value={block.background} none="Aucun" onChange={(background) => onChange({ background })} /></Row>
          <Row label="Bordure"><ColorField value={block.border} none="Aucune" onChange={(border) => onChange({ border })} /></Row>
          <Row label="Arrondi"><NumberField value={block.radius ?? 0} min={0} max={999} onChange={(radius) => onChange({ radius }, true)} /></Row>
        </>
      )}
      {block.kind === "component" && item && (
        <>
          {[...new Set(item.variants.flatMap((variant) => Object.keys(variant)))].map((name) => {
            const values = [...new Set(item.variants.map((variant) => variant[name]).filter((value) => value !== undefined))];
            return values.length > 1 && (
              <Row key={name} label={name}>
                <select className={FIELD} value={String(block.props?.[name] ?? item.props[name] ?? "")} onChange={(event) => chooseVariant(name, event.target.value)}>
                  {values.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </Row>
            );
          })}
          {item.texts.map((layer) => (
            <Row key={layer.layer} label={layer.name}>
              <input className={FIELD} value={block.texts?.[layer.layer] ?? layer.text} onChange={(event) => onChange({ texts: { ...block.texts, [layer.layer]: event.target.value } })} />
            </Row>
          ))}
        </>
      )}
      {block.kind === "react" && component && (
        <>
          {component.props.map((prop) => (
            <PropField key={prop.name} prop={prop} value={block.props?.[prop.name]} onChange={(value) => {
              const props = { ...block.props };
              if (value === undefined) delete props[prop.name];
              else props[prop.name] = value;
              onChange({ props }, prop.type === "boolean" || prop.type === "enum");
            }} />
          ))}
          {!component.props.length && <p className="hint">Aucune propriété trouvée dans son code : ajoutez-les dans la vue Composants.</p>}
        </>
      )}
      {((block.kind === "component" && !item) || (block.kind === "react" && !component)) && <p className="text-[13px] text-danger-text">Ce composant n’est plus dans le projet : réimportez-le, ou supprimez ce bloc.</p>}

      <div className="flex flex-col gap-3 border-t border-line pt-3">
        <Row label="Largeur">
          <span className="flex gap-2">
            <select className={FIELD} value={width} onChange={(event) => onChange({ width: event.target.value === "px" ? 200 : (event.target.value as "auto" | "fill") }, true)}>
              <option value="fill">Remplir</option>
              <option value="auto">Selon le contenu</option>
              <option value="px">Fixe</option>
            </select>
            {typeof block.width === "number" && <NumberField label="Largeur en pixels" value={block.width} min={1} max={6000} onChange={(value) => onChange({ width: value }, true)} />}
          </span>
        </Row>
        <Row label="Hauteur">
          <span className="flex gap-2">
            <select className={FIELD} value={block.height === "auto" ? "auto" : "px"} onChange={(event) => onChange({ height: event.target.value === "px" ? 48 : "auto" }, true)}>
              <option value="auto">Selon le contenu</option>
              <option value="px">Fixe</option>
            </select>
            {typeof block.height === "number" && <NumberField label="Hauteur en pixels" value={block.height} min={1} max={12000} onChange={(value) => onChange({ height: value }, true)} />}
          </span>
        </Row>
        {at?.parent === null && (
          <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={free} onChange={(event) => onPlace(event.target.checked)} />Placer librement sur l’écran</label>
        )}
        {free && (
          <>
            <Row label="À gauche"><NumberField value={block.x ?? 0} min={-2000} max={8000} onChange={(x) => onChange({ x }, true)} /></Row>
            <Row label="En haut"><NumberField value={block.y ?? 0} min={-2000} max={14000} onChange={(y) => onChange({ y }, true)} /></Row>
          </>
        )}
        {boxes.length > 0 && !free && (
          <Row label="Dans">
            <select className={FIELD} value={at?.parent ?? ""} onChange={(event) => onParent(event.target.value || null)}>
              <option value="">L’écran</option>
              {boxes.map((entry, index) => <option key={entry.id} value={entry.id}>{"– ".repeat(entry.depth)}Groupe {index + 1}</option>)}
            </select>
          </Row>
        )}
      </div>
    </section>
  );
}
