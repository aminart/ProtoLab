import { useState, type PointerEvent, type ReactNode } from "react";
import {
  AlignHorizontalSpaceAround, Atom, CheckSquare, ChevronRight, Component, Image, Minus, Plus, RectangleHorizontal, Search, Square, TextCursorInput, Type, WandSparkles,
} from "lucide-react";
import type { BlockKind, FreeBlock, FreeScreensView } from "../../lib/types";
import { BusyButton } from "../ui";
import { blockName, startProps } from "./BlockSettings";
import { KIND_LABEL, newBlock } from "./blocks";

const BASICS: [BlockKind, string, typeof Type][] = [
  ["text", "Texte", Type], ["button", "Bouton", RectangleHorizontal], ["input", "Champ", TextCursorInput], ["checkbox", "Case", CheckSquare],
  ["image", "Image", Image], ["box", "Groupe", Square], ["divider", "Ligne", Minus], ["spacer", "Espace", AlignHorizontalSpaceAround],
];

/** How many components show before « Tout voir ». */
const FIRST = 6;

/**
 * Les blocs que l'on peut poser sur l'écran : un clic les ajoute après l'élément choisi, un
 * glisser-déposer les met où l'on veut. Le modèle peut aussi les écrire à partir d'une description.
 */
export function Palette({ view, list, selected, onAdd, onDrag, onSelect, onComponents, onDescribe, children }: {
  view: FreeScreensView | null;
  list: FreeBlock[];
  selected: string | null;
  onAdd: (block: FreeBlock) => void;
  onDrag: (event: PointerEvent, block: FreeBlock, label: string) => void;
  onSelect: (id: string) => void;
  /** Opens the view of the components: their look, and the React ones. */
  onComponents: () => void;
  /** Absent without a model. True when blocks were added. */
  onDescribe?: (text: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  if (!view) return <p className="p-4 text-sm text-ink-muted">Chargement des blocs…</p>;
  const words = query.trim().toLowerCase();
  const icon = "h-4 w-4 shrink-0 text-ink-subtle";
  const found = [
    ...view.palette.map((item) => ({ id: item.key, name: item.name, icon: <Component className={icon} aria-hidden />, create: () => newBlock("component", { key: item.key, props: item.props }) })),
    ...view.react.map((item) => ({ id: `react:${item.id}`, name: item.name, icon: <Atom className={icon} aria-hidden />, create: () => newBlock("react", { component: item.id, props: startProps(item) }) })),
  ].filter((item) => item.name.toLowerCase().includes(words));
  const source = (create: () => FreeBlock, label: string) => ({
    onClick: () => onAdd(create()),
    onPointerDown: (event: PointerEvent) => onDrag(event, create(), label),
  });

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
      <h2 className="text-[15px] font-bold text-ink">Ajouter à l’écran</h2>
      <div className="grid grid-cols-4 gap-2">
        {BASICS.map(([kind, label, Icon]) => (
          <button key={kind} type="button" className="flex min-h-[64px] cursor-grab flex-col items-center justify-center gap-1.5 rounded-lg border border-line text-[12px] text-ink-body hover:border-accent hover:bg-accent-soft" {...source(() => newBlock(kind), label)}>
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {view.palette.length + view.react.length > 8 && (
        <label className="relative block">
          <span className="sr-only">Chercher un composant</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input className="input-area h-9 py-0 pl-8 text-[13px]" placeholder="Chercher un composant…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      )}
      <section className="flex flex-col gap-1">
        {(found.length > 0 || words) && <h3 className="text-[13px] font-medium text-ink-muted">Vos composants</h3>}
        {found.length > 0 && <ul className="flex flex-col">{(all || words ? found : found.slice(0, FIRST)).map((item) => <Item key={item.id} name={item.name} icon={item.icon} {...source(item.create, item.name)} />)}</ul>}
        {words && !found.length && <p className="hint">Aucun composant de ce nom.</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
          {!all && !words && found.length > FIRST && <button type="button" className="min-h-[28px] text-[13px] font-medium text-accent hover:underline" onClick={() => setAll(true)}>Tout voir ({found.length})</button>}
          <button type="button" className="min-h-[28px] text-[13px] font-medium text-accent hover:underline" onClick={onComponents}>{found.length || words ? "Gérer les composants" : "Importer un composant"}</button>
        </div>
      </section>
      {onDescribe && (
        <Fold title="Décrire ce qu’il faut ajouter">
            <form className="flex flex-col gap-2" onSubmit={async (event) => {
              event.preventDefault();
              if (!wish.trim() || busy) return;
              setBusy(true);
              if (await onDescribe(wish)) setWish("");
              setBusy(false);
            }}>
              <textarea rows={2} aria-label="Décrire ce qu’il faut ajouter" className="input-area text-[13px]" placeholder="Décrivez ce qu’il faut ajouter : « une liste de demandes avec un filtre »" value={wish} disabled={busy} onChange={(event) => setWish(event.target.value)} />
              <BusyButton type="submit" className="btn-secondary btn-sm self-start" busy={busy} disabled={!wish.trim()}>
                <WandSparkles className="h-4 w-4" aria-hidden />
                Créer les blocs
              </BusyButton>
            </form>
        </Fold>
      )}
      {list.length > 0 && (
        <Fold title="Blocs de l’écran">
          <Layers blocks={list} view={view} selected={selected} onSelect={onSelect} />
        </Fold>
      )}
      {children}
    </div>
  );
}

/** A part of the panel one opens when needed. */
export function Fold({ title, note, plain, children }: { title: string; note?: string; /** Without the line above. */ plain?: boolean; children: ReactNode }) {
  return (
    <details className={`group/fold ${plain ? "" : "border-t border-line pt-3"}`}>
      <summary className="flex min-h-[28px] cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-body [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle transition-transform group-open/fold:rotate-90" aria-hidden />
        {title}
        {note && <span className="font-normal text-ink-subtle">{note}</span>}
      </summary>
      <div className="flex flex-col gap-4 pt-3">{children}</div>
    </details>
  );
}

function Item({ name, icon, ...handlers }: { name: string; icon: ReactNode; onClick: () => void; onPointerDown: (event: PointerEvent) => void }) {
  return (
    <li>
      <button type="button" className="flex min-h-[36px] w-full cursor-grab items-center gap-2 rounded-lg px-2 text-left text-sm text-ink-body hover:bg-surface-3" {...handlers}>
        {icon}
        <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
        <Plus className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
      </button>
    </li>
  );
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
