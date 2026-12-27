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
  ["image", "Image", Image], ["box", "Groupe", Square], ["divider", "Séparateur", Minus], ["spacer", "Espace", AlignHorizontalSpaceAround],
];

/**
 * Les blocs que l'on peut poser sur l'écran : un clic les ajoute après l'élément choisi, un
 * glisser-déposer les met où l'on veut. Le modèle peut aussi les écrire à partir d'une description.
 */
export function Palette({ view, list, selected, onAdd, onDrag, onSelect, onReact, onDescribe, children }: {
  view: FreeScreensView | null;
  list: FreeBlock[];
  selected: string | null;
  onAdd: (block: FreeBlock) => void;
  onDrag: (event: PointerEvent, block: FreeBlock, label: string) => void;
  onSelect: (id: string) => void;
  /** Opens the view where React components are imported. */
  onReact: () => void;
  /** Absent without a model. True when blocks were added. */
  onDescribe?: (text: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  if (!view) return <p className="p-4 text-sm text-ink-muted">Chargement des blocs…</p>;
  const words = query.trim().toLowerCase();
  const components = view.palette.filter((item) => item.name.toLowerCase().includes(words));
  const reacts = view.react.filter((item) => item.name.toLowerCase().includes(words));
  const source = (create: () => FreeBlock, label: string) => ({
    onClick: () => onAdd(create()),
    onPointerDown: (event: PointerEvent) => onDrag(event, create(), label),
  });

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
      {onDescribe && (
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
      )}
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
      <Group title="Design system" empty={components.length ? "" : words ? "Aucun composant de ce nom." : "Importez votre bibliothèque ou des maquettes : leurs composants apparaîtront ici."}>
        {components.map((item) => <Item key={item.key} name={item.name} icon={<Component className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />} {...source(() => newBlock("component", { key: item.key, props: item.props }), item.name)} />)}
      </Group>
      <Group title="Composants React" empty={reacts.length ? "" : words ? "Aucun composant de ce nom." : "Aucun composant React dans ce projet."}
        action={!view.react.length && <button type="button" className="self-start text-[13px] font-medium text-accent hover:underline" onClick={onReact}>Importer ou écrire un composant</button>}>
        {reacts.map((item) => <Item key={item.id} name={item.name} icon={<Atom className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />} {...source(() => newBlock("react", { component: item.id, props: startProps(item) }), item.name)} />)}
      </Group>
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
export function Fold({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <details className="group border-t border-line pt-3">
      <summary className="flex min-h-[28px] cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-body [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle transition-transform group-open:rotate-90" aria-hidden />
        {title}
        {note && <span className="font-normal text-ink-subtle">{note}</span>}
      </summary>
      <div className="flex flex-col gap-4 pt-3">{children}</div>
    </details>
  );
}

function Group({ title, empty, action, children }: { title: string; empty: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{title}</h2>
      {empty ? <p className="hint">{empty}</p> : <ul className="flex flex-col">{children}</ul>}
      {action}
    </section>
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
