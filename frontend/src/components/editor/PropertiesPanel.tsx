import { useEffect, useMemo, useState, type ReactNode } from "react";

import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, RotateCcw, Trash2, X } from "lucide-react";
import type { FreeBlock, FreeScreensView } from "../../lib/types";
import type { Action, Condition, Entity, FieldRule, GestureAction, Gestures, Query, ListBinding, Model, PNode, Screen, TextBinding } from "../../player/types";
import { findNode, findParent, layerLabel, nodeKind, nodeLabel, walk } from "./describe";
import { AutomaticSection, automaticFor } from "./Automatic";
import { BlockLook, BlockSize, blockName } from "./BlockSettings";
import { KIND_LABEL } from "./blocks";
import { Fold } from "./Palette";
import { hiddenAtStart, keptBy, setBy, shownIn, variableLabel } from "./kept";
import { QuickActions } from "./QuickActions";
import { Rules, Sentence } from "./Rules";
import { namesOf } from "../../player/rules";
import { Places } from "./Places";
import { choicesOf, grouped, likelyChoices, searchChoices, type Choice } from "./shows";
import { orders } from "../../player/query";

/** Local copy of a behaviour: several quick changes in a row build on each other while the server answers. */
function useDraft<T>(value: T): [T, (next: T) => void] {
  const [draft, setDraft] = useState(value);
  const signature = JSON.stringify(value);
  useEffect(() => setDraft(value), [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return [draft, setDraft];
}

type Kind = "fields" | "actions" | "lists" | "bindings" | "visibility" | "rules" | "gestures" | "queries";
const FORMATS: [FieldRule["format"], string][] = [
  ["text", "Texte"],
  ["long_text", "Texte long"],
  ["number", "Nombre"],
  ["date", "Date"],
  ["email", "E-mail"],
  ["phone", "Téléphone"],
  ["select", "Liste de choix"],
];
const OPERATORS: [string, string][] = [
  ["==", "est"],
  ["!=", "n’est pas"],
  [">", "est plus grand que"],
  ["<", "est plus petit que"],
  ["not_empty", "est rempli"],
  ["empty", "est vide"],
];

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
      {title && <h2 className="text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">{title}</h2>}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="w-[112px] shrink-0 text-ink-muted">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

const control = "input-area min-h-[34px] py-1 text-[13px]";

/** Champ texte enregistré à la sortie du champ (pas à chaque frappe). */
function LazyInput({ value, onCommit, placeholder, type = "text" }: { value: string; onCommit: (value: string) => void; placeholder?: string; type?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={control}
      type={type}
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
    />
  );
}

/** What changed in a mockup of Figma, and the way back. */
export function LayoutChanges({ screen, onReset }: { screen: Screen; onReset: () => Promise<void> }) {
  const lines = screen.layout_changes ?? [];
  if (!lines.length) return null;
  return (
    <div className="rounded-lg bg-surface-2 p-3 text-[12px] text-ink-muted">
      <p className="font-semibold text-ink">Changé dans ProtoLab</p>
      <ul className="mt-1 list-disc pl-4">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      <button type="button" className="btn-ghost btn-sm mt-1 min-h-[30px] px-2" onClick={() => void onReset()}>
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        Revenir à Figma
      </button>
    </div>
  );
}

/** The block selected, when the element is one: placed in ProtoLab, its look is set here. */
export interface BlockEditing {
  block: FreeBlock;
  list: FreeBlock[];
  view: FreeScreensView;
  /** Directly on the screen (or in a layer of Figma), not in a group. */
  top: boolean;
  onChange: (update: Partial<FreeBlock>, now?: boolean) => void;
  onParent?: (parent: string | null) => void;
  onPlace: (free: boolean) => void;
}

/**
 * Propriétés de l'élément sélectionné : ce qu'il montre, puis ce qu'il fait. Le reste (textes venus
 * des données, visibilité, taille) est replié. Chaque réglage est vérifié, s'inscrit dans
 * l'historique et peut être annulé.
 */
export function PropertiesPanel({ model, screen, node, editing, onSelect, onSet, onAutomatic, onText, onEditable, onStep, onDuplicate, onRemove, onResetLayout, onComponent, onVariable, onKept, onOpen }: {
  model: Model;
  screen: Screen;
  node: PNode;
  editing: BlockEditing | null;
  onSelect: (node: PNode) => void;
  onSet: (kind: Kind, key: string, value: Record<string, unknown> | null) => Promise<void>;
  /** Turns on or off what the element does by itself. */
  onAutomatic: (ids: string[], on: boolean) => Promise<void>;
  /** The text of a layer of Figma, or of a component. */
  onText: (id: string, text: string) => Promise<void>;
  /** The element becomes a field one types in, or a plain element again. */
  onEditable: (id: string, on: boolean) => Promise<void>;
  onStep: (by: -1 | 1) => void;
  onDuplicate: () => void;
  /** Removes a block; hides a layer of Figma, or shows it again. */
  onRemove: () => void;
  onResetLayout: () => Promise<void>;
  /** Opens a component of Figma, set once for all its instances. */
  onComponent: (key: string) => void;
  /** Creates a number a rule can change. */
  onVariable: (name: string) => Promise<void>;
  /** Changes what a click keeps for the next screens. */
  onKept: (node: string, variable: string, value: string) => Promise<void>;
  /** Shows an element of another screen. */
  onOpen: (screen: string, node: string) => void;
}) {
  const isRoot = node.id === screen.root?.id;
  const behaviors = screen.behaviors;
  const entities = model.entities;
  const entity = (name: string | null | undefined) => entities.find((item) => item.name === name);
  const group = screen.groups?.find((item) => item.container === node.id);
  const parent = findParent(screen.root, node.id);
  const parentGroup = parent ? screen.groups?.find((item) => item.container === parent.id) : undefined;
  const inputs: PNode[] = [];
  walk(screen.root, (child) => child.role === "input" && inputs.push(child));
  const action = behaviors.actions?.[node.id];
  const block = editing?.block;
  // A layer inside a component placed in ProtoLab moves with it.
  const inner = Boolean(block && block.id !== node.id);
  const hidden = isHidden(screen.root, node.id);
  const copied = node.id.includes("~c") && !block;
  const texts: PNode[] = [];
  if (!block || inner) walk(node, (item) => { if (item.type === "text" && !behaviors.bindings?.[item.id] && !model.figma_variables?.[item.vars?.text ?? ""]) texts.push(item); });
  const tool = "nn-icon-btn h-9 w-9 disabled:opacity-40";
  const click = (
    <Section title="Au clic">
      <QuickActions key={node.id} model={model} screen={screen} node={node} action={action} onSet={(value) => onSet("actions", node.id, value)} />
      {node.role !== "input" && <Rules key={`rules-${node.id}`} model={model} screen={screen} lines={behaviors.rules?.[node.id]?.lines ?? []} onCreate={onVariable} onSet={(lines) => onSet("rules", node.id, lines.length ? { lines } : null)} />}
    </Section>
  );
  const table = behaviors.tables?.[node.id];
  const inTable = Object.keys(behaviors.tables ?? {}).find((id) => behaviors.tables![id].rows.some((row) => row.node === node.id));
  const query = behaviors.queries?.[node.id];
  const setQuery = (patch: Partial<Query>) => {
    const next = { ...(query?.search !== undefined ? { search: query.search } : {}), ...(query?.sort ? { sort: query.sort } : {}), ...patch };
    return onSet("queries", node.id, Object.values(next).some((value) => value !== undefined) ? (next as Record<string, unknown>) : null);
  };
  // Fields and lists have something of their own to set first; a click on a text is rare.
  const clickFirst = Boolean(action || node.nav || behaviors.rules?.[node.id]) || (!table && node.type !== "text" && !group && node.role !== "input" && (node.role !== undefined || Boolean(node.component || node.react) || !(node.children?.length)));
  const alone = automaticFor(screen, node);
  // Recognised as a field: the same switch, with its reason, among what is automatic.
  const editable = !isRoot && !group && canBeField(screen, node) && !alone.some((item) => item.family === "fields");
  // A field with a link of Figma, or an action: a click leaves the screen before one can type.
  const typing = node.role === "input" && !node.nav && !action && !node.reactions?.some((reaction) => reaction.trigger === "click");
  const typeIn = (
    <label className="flex items-center gap-2 text-[13px] text-ink">
      <input type="checkbox" checked={typing} onChange={(event) => void onEditable(node.id, event.target.checked)} />
      Champ à remplir
    </label>
  );
  let component: PNode | null = node;
  while (component && !component.component) component = findParent(screen.root, component.id);
  const kept = keptBy(model, screen, node);
  const concealed = useMemo(() => hiddenAtStart(model, screen, node), [model, screen, node]);
  const shown = kept.length ? shownIn(model, kept.map((item) => item.variable)) : [];
  // A text that shows what a click kept: where it comes from is the first thing to know of it.
  const bound = node.type === "text" && model.figma_variables?.[node.vars?.text ?? ""] ? node.vars!.text! : null;
  const givers = bound ? setBy(model, bound) : [];
  const displays = node.type === "text" && (
    <TextSection text={node.text ?? ""} kept={bound ? `${variableLabel(model, bound)}${givers.length ? ", retenu au clic" : ", variable Figma"}` : undefined}
      binding={behaviors.bindings?.[node.id]} entities={entities} typed={model.typed_fields ?? []} model={model} screen={screen} onSet={(value) => onSet("bindings", node.id, value)}>
      {!behaviors.bindings?.[node.id] && <Places label="Vient de" places={givers} counted onOpen={onOpen} />}
    </TextSection>
  );
  const more = [behaviors.visibility?.[node.id], behaviors.bindings?.[node.id], behaviors.gestures?.[node.id]].filter(Boolean).length;

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-subtle">{block && !inner ? KIND_LABEL[block.kind] : nodeKind(node, Boolean(action))}</p>
          <p className="truncate text-[15px] font-bold text-ink">{block && !inner && editing ? blockName(block, editing.view) : nodeLabel(node)}</p>
        </div>
        {!isRoot && !inner && (
          <div className="flex shrink-0" role="group" aria-label="Dupliquer, retirer">
            {!copied && <button type="button" className={tool} aria-label="Dupliquer" title="Dupliquer" onClick={onDuplicate}><Copy className="h-4 w-4" aria-hidden /></button>}
            {block || copied
              ? <button type="button" className={`${tool} hover:text-danger-text`} aria-label="Supprimer" title="Supprimer (Suppr)" onClick={onRemove}><Trash2 className="h-4 w-4" aria-hidden /></button>
              : <button type="button" className={tool} aria-label={hidden ? "Afficher" : "Masquer"} title={hidden ? "Afficher" : "Masquer (Suppr)"} onClick={onRemove}>{hidden ? <Eye className="h-4 w-4" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />}</button>}
          </div>
        )}
      </div>

      {concealed && (
        <div className="rounded-lg bg-surface-2 p-3 text-[13px] leading-normal text-ink-muted">
          <p className="font-semibold text-ink">Caché au départ dans Figma</p>
          {concealed.by.length ? (
            <p>
              Apparaît après un clic sur{" "}
              {concealed.by.slice(0, 3).map((item, index) => (
                <span key={`${item.screen}:${item.node.id}`}>
                  {index > 0 && " ou "}
                  <button type="button" className="text-left font-medium text-accent hover:underline" onClick={() => onOpen(item.screen, item.node.id)}>« {nodeLabel(item.node)} »</button>
                  {item.screen !== screen.id && ` (${item.name})`}
                </span>
              ))}
              {concealed.by.length > 3 && "…"}
            </p>
          ) : <p>Aucun clic ne le fait apparaître : c’est la variable « {variableLabel(model, concealed.variable)} » de Figma qui le montre.</p>}
        </div>
      )}

      {parentGroup && !group && (
        <button type="button" className="btn-soft btn-sm self-start" onClick={() => parent && onSelect(parent)}>
          Cet élément fait partie d’une liste : régler la liste
        </button>
      )}

      {inTable && (
        <button type="button" className="btn-soft btn-sm self-start" onClick={() => { const holder = findNode(screen.root, inTable); if (holder) onSelect(holder); }}>
          Cet élément fait partie d’une liste : régler la liste
        </button>
      )}

      {block && !inner && editing && <BlockLook block={block} view={editing.view} onChange={editing.onChange} />}
      {texts.length > 0 && texts.length <= 4 && !isRoot && !group && (
        <div className="flex flex-col gap-2">
          {texts.map((text) => <Row key={text.id} label={texts.length > 1 ? layerLabel(text.name, node.role === "input") : "Texte"}><LazyInput value={text.text ?? ""} onCommit={(value) => void onText(text.id, value)} /></Row>)}
        </div>
      )}

      <AutomaticSection items={alone} onChange={(item, on) => onAutomatic([item.id], on)} />
      {bound && displays}
      {editable && typing && typeIn}
      {clickFirst && click}
      {kept.length > 0 && (
        <Section title="Ce choix retient">
          {kept.map((item) => <Row key={item.variable} label={item.label}><LazyInput value={item.value} onCommit={(value) => void onKept(node.id, item.variable, value)} /></Row>)}
          <Places label="Affiché dans" places={shown} onOpen={onOpen} />
        </Section>
      )}
      {node.role === "input" && (
        <FieldSection rule={behaviors.fields?.[node.id]} entities={entities} onSet={(value) => onSet("fields", node.id, value)} />
      )}
      {group && (
        <ListSection
          list={behaviors.lists?.[node.id]}
          found={query?.search}
          onFound={(search) => setQuery({ search })}
          texts={group.texts.map((id) => findNode(screen.root, id)).filter((item): item is PNode => Boolean(item))}
          inputs={inputs}
          entities={entities}
          screens={model.screens.filter((item) => item.id !== screen.id)}
          onSet={(value) => onSet("lists", node.id, value)}
        />
      )}

      {table && <TableSection query={query} inputs={inputs} entity={entity(table.entity)} records={model.seed[table.entity] ?? []} onSet={setQuery} />}

      <Fold title="Plus de réglages" note={more ? `· ${more} en place` : undefined}>
        {editable && !typing && typeIn}
        {!clickFirst && !isRoot && click}
        <VariantClick node={node} model={model} action={action} onSet={(value) => onSet("actions", node.id, value)} />
        {!bound && displays}
        <VisibilitySection condition={behaviors.visibility?.[node.id]} model={model} entity={entity} onSet={(value) => onSet("visibility", node.id, value)} />
        {node.role !== "input" && <GestureSection key={node.id} model={model} screen={screen} gestures={behaviors.gestures?.[node.id] ?? {}} row={Boolean(inTable || (parent && behaviors.lists?.[parent.id]))} onSet={(value) => onSet("gestures", node.id, value)} />}
        {block && !inner && editing && (
          <Section title="Taille et place">
            <BlockSize block={block} blocks={editing.list} top={editing.top} onChange={editing.onChange} onParent={editing.onParent} onPlace={editing.onPlace} />
          </Section>
        )}
        {!isRoot && !inner && (
          <div className="flex items-center gap-2 text-[13px]" role="group" aria-label="Ordre">
            <span className="w-[112px] shrink-0 text-ink-muted">Ordre</span>
              <button type="button" className={tool} aria-label="Monter" title="Monter (Alt + ↑)" onClick={() => onStep(-1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
              <button type="button" className={tool} aria-label="Descendre" title="Descendre (Alt + ↓)" onClick={() => onStep(1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
          </div>
        )}
        <LayoutChanges screen={screen} onReset={onResetLayout} />
      </Fold>
      {component?.component && (
        <button type="button" className="self-start text-left text-[13px] font-medium text-accent hover:underline" title={`Composant « ${component.component.set || component.component.name} »`} onClick={() => onComponent(component.component!.setKey || component.component!.key)}>
          Modifier partout où il est utilisé
        </button>
      )}
      {!block && !component?.component && !node.react && <p className="text-[13px] leading-normal text-ink-subtle">Le style (couleurs, police, tailles) se change dans Figma.</p>}
    </div>
  );
}

/** A text, or a box with a text or two: what a field looks like in a mockup. */
function canBeField(screen: Screen, node: PNode): boolean {
  if (node.type === "svg" || node.role === "checkbox" || node.role === "upload" || node.role === "slider") return false;
  for (let around = findParent(screen.root, node.id); around; around = findParent(screen.root, around.id)) {
    // An item of a list shows its data; a layer of a field is the field's.
    if (screen.behaviors.lists?.[around.id] && !screen.behaviors.lists[around.id].auto) return false;
    if (around.role === "input") return false;
  }
  let texts = 0;
  let fields = 0;
  walk(node, (item) => { if (item.type === "text") texts++; if (item.role === "input" && item !== node) fields++; });
  return texts <= 3 && !fields;
}

function VariantClick({ node, model, action, onSet }: { node: PNode; model: Model; action?: Action; onSet: (value: Record<string, unknown> | null) => Promise<void> }) {
  const variants = node.component?.setKey ? model.variants?.[node.component.setKey] : undefined;
  if (!node.component || !variants?.length) return null;
  const choices: { value: string; label: string; type: "toggle" | "select"; props: Record<string, string> }[] = [];
  for (const prop of Object.keys(node.component.props)) {
    const values = [...new Set(variants.map((variant) => variant.props[prop]).filter(Boolean))].filter((value) => value !== node.component!.props[prop]);
    if (values.length > 8) continue;
    for (const value of values) {
      choices.push({ value: `toggle|${prop}|${value}`, label: `Bascule ${prop} → ${value}`, type: "toggle", props: { [prop]: value } });
      choices.push({ value: `select|${prop}|${value}`, label: `Sélection (onglets) ${prop} → ${value}`, type: "select", props: { [prop]: value } });
    }
  }
  if (!choices.length) return null;
  const current = action && (action.type === "toggle" || action.type === "select") && action.props ? `${action.type}|${Object.keys(action.props)[0]}|${Object.values(action.props)[0]}` : "";
  return (
    <Row label="Change d’état">
      <select
        className={control}
        value={current}
        onChange={(event) => {
          const choice = choices.find((item) => item.value === event.target.value);
          void onSet(choice ? { type: choice.type, props: choice.props } : null);
        }}
      >
        <option value="">{node.change?.click ? "Comme dans Figma" : "Non"}</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

function FieldSection({ rule, entities, onSet }: { rule?: FieldRule; entities: Entity[]; onSet: (value: Record<string, unknown> | null) => Promise<void> }) {
  const [current, setCurrent] = useDraft<FieldRule>(rule ?? { entity: null, field: null, required: false, format: "text", message: "" });
  const update = (patch: Partial<FieldRule>) => {
    const next = { ...current, ...patch };
    setCurrent(next);
    void onSet(next);
  };
  const numeric = (value: string) => (value.trim() === "" ? null : Number(value.replace(",", ".")));
  return (
    <Section>
      {rule?.field && !rule.entity && <p className="hint">Ce qui est saisi est retenu sous « {rule.field} » : un texte peut l’afficher plus loin (Affiche › Ce qui a été saisi).</p>}
      <Row label="Type de saisie">
        <select className={control} value={current.format} onChange={(event) => update({ format: event.target.value as FieldRule["format"] })}>
          {FORMATS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      {current.format === "select" && (
        <Row label="Choix">
          <textarea
            className={`${control} min-h-[72px] py-1.5`}
            defaultValue={(current.options ?? []).join("\n")}
            key={(current.options ?? []).join("|")}
            placeholder={"Un choix par ligne"}
            aria-label="Choix de la liste, un par ligne"
            onBlur={(event) => {
              const options = event.target.value.split("\n").map((item) => item.trim()).filter(Boolean);
              if (options.join("|") !== (current.options ?? []).join("|")) update({ options });
            }}
          />
        </Row>
      )}
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={current.required} onChange={(event) => update({ required: event.target.checked })} />
        Obligatoire
      </label>
      <Fold title="Règles du champ">
        {current.format === "number" ? (
          <>
            <Row label="Minimum">
              <LazyInput type="number" value={current.min !== undefined && current.min !== null ? String(current.min) : ""} onCommit={(value) => update({ min: numeric(value) ?? undefined })} />
            </Row>
            <Row label="Maximum">
              <LazyInput type="number" value={current.max !== undefined && current.max !== null ? String(current.max) : ""} onCommit={(value) => update({ max: numeric(value) ?? undefined })} />
            </Row>
          </>
        ) : (
          <Row label="Longueur max">
            <LazyInput type="number" value={current.max_length !== undefined && current.max_length !== null ? String(current.max_length) : ""} onCommit={(value) => update({ max_length: numeric(value) ?? undefined })} />
          </Row>
        )}
        <Row label="Message d’erreur">
          <LazyInput value={current.message} placeholder="Ex. : Indiquez un montant" onCommit={(value) => update({ message: value })} />
        </Row>
        {entities.length > 0 && (
          <Row label="Enregistré dans">
            <select
              className={control}
              value={current.entity && current.field ? `${current.entity}.${current.field}` : ""}
              onChange={(event) => {
                const [entityName, field] = event.target.value.split(".");
                update({ entity: entityName || null, field: field || null });
              }}
            >
              <option value="">Nulle part</option>
              {entities.map((item) => (
                <optgroup key={item.name} label={item.label}>
                  {item.fields.map((field) => (
                    <option key={field.name} value={`${item.name}.${field.name}`}>
                      {field.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Row>
        )}
        {rule && (
          <button type="button" className="self-start text-xs font-medium text-accent hover:underline" onClick={() => void onSet(null)}>
            Retirer les règles
          </button>
        )}
      </Fold>
    </Section>
  );
}

/** The figure a calculation replaces: « 36 » in « Total : 36 € ». */
const numberIn = (text: string): string | undefined => text.match(/\d[\d\s]*(?:[.,]\d+)?/)?.[0].trim();

/** The part of a text a typed value most likely replaces: its last word (« Bonjour Marie » → « Marie »). */
function guessPart(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.length > 1 ? words[words.length - 1].replace(/[.,!?;:]+$/, "") : text;
}

function TextSection({ text, kept, binding, entities, typed, model, screen, onSet, children }: { /** The variable shown, instead of the text of the mockup. */ kept?: string; children?: ReactNode; model: Model; screen: Screen; text: string; binding?: TextBinding; entities: Entity[]; typed: { name: string; label: string; screen: string }[]; onSet: (value: Record<string, unknown> | null) => Promise<void> }) {
  const names = useMemo(() => namesOf(model, screen), [model, screen]);
  const [working, setWorking] = useState(false);
  const [finding, setFinding] = useState(false);
  const all = useMemo(() => choicesOf(entities, typed), [entities, typed]);
  if (!names.subjects.length) return null;
  const formula = binding?.entity === "calcul" ? binding.formula ?? "" : null;
  const current = working || formula !== null ? "calcul" : binding?.entity === "saisie" ? `field|saisie|${binding.field}` : binding ? (binding.aggregate === "count" ? `count|${binding.entity}` : binding.aggregate === "sum" ? `sum|${binding.entity}|${binding.field}` : `field|${binding.entity}|${binding.field}`) : "";
  const likely = likelyChoices(all, model, screen, text, current);
  const choose = (value: string) => {
    const [type, entityName, field] = value.split("|");
    if (!type) return void onSet(null);
    if (type === "field" && entityName === "saisie") return void onSet({ entity: "saisie", field, part: guessPart(text) });
    void onSet(type === "field" ? { entity: entityName, field } : { entity: entityName, field: field ?? null, aggregate: type });
  };
  return (
    <Section title="Affiche">
      <select
        className={control}
        value={finding ? "more" : current}
        aria-label="Ce que le texte affiche"
        onChange={(event) => {
          const { value } = event.target;
          setFinding(value === "more");
          setWorking(value === "calcul");
          if (value !== "more" && value !== "calcul") choose(value);
        }}
      >
        <option value="">{kept ?? "Le texte de la maquette"}</option>
        <option value="calcul">Un calcul…</option>
        {grouped(likely).map(([group, items]) => (
          <optgroup key={group} label={group}>
            {items.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </optgroup>
        ))}
        {likely.length < all.length && <option value="more">Autres données…</option>}
      </select>
      {finding && <Finder all={all} onPick={(value) => { setFinding(false); choose(value); }} onClose={() => setFinding(false)} />}
      {(working || formula !== null) && (
        <Sentence key={formula ?? ""} names={names} how="formula" value={formula ?? ""} label="Calcul" placeholder="Ex. : quantité × prix" action="Enregistrer" onCancel={working ? () => setWorking(false) : undefined}
          onDone={(next) => { setWorking(false); if (next !== formula) void onSet({ entity: "calcul", formula: next, part: binding?.part ?? numberIn(text) }); }} />
      )}
      {binding?.entity === "saisie" && (
        <Row label="Remplace">
          <LazyInput
            value={binding.part ?? text}
            placeholder={text}
            onCommit={(value) => void onSet({ entity: "saisie", field: binding.field, part: value.trim() || text })}
          />
        </Row>
      )}
      {binding?.entity === "saisie" && <p className="hint">La partie du texte remplacée par la saisie : « Marie » dans « Bonjour Marie ».</p>}
      {children}
    </Section>
  );
}

/** All the data of the prototype, to search by name. */
function Finder({ all, onPick, onClose }: { all: Choice[]; onPick: (value: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const found = searchChoices(all, query);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-2" role="group" aria-label="Autres données" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <div className="flex items-center gap-1">
        <input autoFocus type="search" className={`${control} min-w-0 flex-1`} aria-label="Chercher une donnée" placeholder="Chercher une donnée" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" className="nn-icon-btn h-8 w-8 shrink-0" aria-label="Fermer les autres données" title="Fermer" onClick={onClose}><X className="h-4 w-4" aria-hidden /></button>
      </div>
      <div className="max-h-[260px] overflow-y-auto">
        {!found.length && <p className="px-2 py-1 text-[13px] text-ink-muted">Aucune donnée de ce nom.</p>}
        {grouped(found).map(([group, items]) => (
          <section key={group} aria-label={group}>
            <h3 className="px-2 pb-0.5 pt-2 text-[12px] font-bold text-ink-subtle">{group}</h3>
            {items.map((item) => <button key={item.value} type="button" className="block min-h-[30px] w-full rounded-md px-2 py-1 text-left text-[13px] text-ink hover:bg-surface-3" onClick={() => onPick(item.value)}>{item.label}</button>)}
          </section>
        ))}
      </div>
    </div>
  );
}

function ListSection({ list, found, onFound, texts, inputs, entities, screens, onSet }: {
  list?: ListBinding;
  /** The search field recognised in the mockup. */
  found?: string;
  onFound: (search: string) => Promise<void>;
  texts: PNode[];
  inputs: PNode[];
  entities: Entity[];
  screens: Screen[];
  onSet: (value: Record<string, unknown> | null) => Promise<void>;
}) {
  if (!entities.length) {
    return (
      <Section title="Liste">
        <p className="text-[13px] text-ink-muted">Ajoutez d’abord des données (bouton « + » de la liste des écrans), ou demandez à l’IA d’en générer.</p>
      </Section>
    );
  }
  const [current, setCurrent] = useDraft<ListBinding>(list ?? { entity: entities[0].name, template: "", items: [], fields: {}, target: null });
  const fields = entities.find((item) => item.name === current.entity)?.fields ?? [];
  const update = (patch: Partial<ListBinding>) => {
    const next = { ...current, ...patch };
    setCurrent(next);
    void onSet(next);
  };
  return (
    <Section title="Liste">
      <Row label="Remplie par">
        <select className={control} value={list ? current.entity : ""} onChange={(event) => (event.target.value ? update({ entity: event.target.value, fields: {} }) : void onSet(null))}>
          <option value="">Les éléments de la maquette</option>
          {entities.map((item) => (
            <option key={item.name} value={item.name}>
              {item.label}
            </option>
          ))}
        </select>
      </Row>
      {list && (
        <>
          {texts.map((text) => (
            <Row key={text.id} label={`« ${nodeLabel(text).slice(0, 14)} »`}>
              <select className={control} value={current.fields[text.id] ?? ""} onChange={(event) => update({ fields: { ...current.fields, [text.id]: event.target.value } })}>
                <option value="">Texte de la maquette</option>
                {fields.map((field) => (
                  <option key={field.name} value={field.name}>
                    {field.label}
                  </option>
                ))}
              </select>
            </Row>
          ))}
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={Boolean(current.sortable)} onChange={(event) => update({ sortable: event.target.checked })} />
            Glisser-déposer pour réordonner, ou déplacer vers une autre liste de l’écran
          </label>
          <Row label="Au clic ouvre">
            <select className={control} value={current.target ?? ""} onChange={(event) => update({ target: event.target.value || null })}>
              <option value="">Rien</option>
              {screens.map((screen) => (
                <option key={screen.id} value={screen.id}>
                  {screen.name}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Trier par">
            <select
              className={control}
              value={current.sort ? `${current.sort.field}|${current.sort.order}` : ""}
              onChange={(event) => {
                const [field, order] = event.target.value.split("|");
                update({ sort: field ? { field, order: order as "asc" | "desc" } : undefined });
              }}
            >
              <option value="">Ordre des données</option>
              {fields.flatMap((field) => [
                <option key={`${field.name}asc`} value={`${field.name}|asc`}>
                  {field.label} (croissant)
                </option>,
                <option key={`${field.name}desc`} value={`${field.name}|desc`}>
                  {field.label} (décroissant)
                </option>,
              ])}
            </select>
          </Row>
          {inputs.length > 0 && (
            <Row label="Recherche">
              <select className={control} value={current.search ?? found ?? ""} onChange={(event) => (current.search === undefined && found ? void onFound(event.target.value) : update({ search: event.target.value || undefined }))}>
                <option value="">Aucune</option>
                {inputs.map((input) => (
                  <option key={input.id} value={input.id}>
                    {nodeLabel(input)}
                  </option>
                ))}
              </select>
            </Row>
          )}
        </>
      )}
    </Section>
  );
}

/** What acts on the rows drawn one by one: a search field, their order. */
function TableSection({ query, inputs, entity, records, onSet }: { query?: Query; inputs: PNode[]; entity?: Entity; records: Model["seed"][string]; onSet: (patch: Partial<Query>) => Promise<void> }) {
  if (!entity) return null;
  return (
    <Section title={`Liste · ${entity.label}`}>
      <Row label="Trier par">
        <select className={control} value={query?.sort ? `${query.sort.field}|${query.sort.order}` : ""} onChange={(event) => {
          const [field, order] = event.target.value.split("|");
          void onSet({ sort: field ? { field, order: order as "asc" | "desc" } : undefined });
        }}>
          <option value="">Ordre de la maquette</option>
          {orders(entity, records).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </Row>
      {inputs.length > 0 && (
        <Row label="Recherche">
          <select className={control} value={query?.search ?? ""} onChange={(event) => void onSet({ search: event.target.value })}>
            <option value="">Aucune</option>
            {inputs.map((input) => <option key={input.id} value={input.id}>{nodeLabel(input)}</option>)}
          </select>
        </Row>
      )}
    </Section>
  );
}

const GESTURES: [keyof Gestures, string][] = [["left", "Balayer à gauche"], ["right", "Balayer à droite"], ["hold", "Appui long"]];

function GestureSection({ model, screen, gestures, row, onSet }: { model: Model; screen: Screen; gestures: Gestures; row: boolean; onSet: (value: Record<string, unknown> | null) => Promise<void> }) {
  const [added, setAdded] = useState<keyof Gestures | null>(null);
  const shown = GESTURES.filter(([name]) => gestures[name] || name === added);
  const left = GESTURES.filter((item) => !shown.includes(item));
  const change = (name: keyof Gestures, value: string) => {
    const next = { ...gestures };
    if (value) next[name] = (value === "back" || value === "delete" ? { type: value, target: null } : { type: "navigate", target: value }) as GestureAction;
    else delete next[name];
    if (!value) setAdded(null);
    if (value || gestures[name]) void onSet(Object.keys(next).length ? next : null);
  };
  return (
    <Section title="Gestes">
      {shown.map(([name, label]) => (
        <Row key={name} label={label}>
          <select className={control} value={gestures[name] ? gestures[name]!.target ?? gestures[name]!.type : ""} onChange={(event) => change(name, event.target.value)}>
            <option value="">Rien</option>
            {row && <option value="delete">Supprimer la ligne</option>}
            <option value="back">Revenir</option>
            <optgroup label="Aller à">{model.screens.filter((item) => item.id !== screen.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
          </select>
        </Row>
      ))}
      {left.length > 0 && (
        <select className={control} aria-label="Ajouter un geste" value="" onChange={(event) => setAdded(event.target.value as keyof Gestures)}>
          <option value="">Ajouter un geste…</option>
          {left.map(([name, label]) => <option key={name} value={name}>{label}</option>)}
        </select>
      )}
    </Section>
  );
}

function VisibilitySection({ condition, model, entity, onSet }: {
  condition?: Condition;
  model: Model;
  entity: (name: string | null | undefined) => Entity | undefined;
  onSet: (value: Record<string, unknown> | null) => Promise<void>;
}) {
  const [current, setCurrent] = useDraft<Condition>(condition ?? {});
  const profiles = model.profiles ?? [];
  const save = (next: Condition) => {
    setCurrent(next);
    const hasData = next.entity && next.field && next.op;
    void onSet(hasData || next.variable || next.profiles?.length ? { ...next } : null);
  };
  const fields = entity(current.entity)?.fields ?? [];
  const variables = model.variables ?? [];
  const variable = variables.find((item) => item.name === current.variable);
  return (
    <Section title="Visible">
      {variables.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ink-muted">Seulement si une variable…</span>
          <select
            className={control}
            aria-label="Variable de la condition"
            value={current.variable ?? ""}
            onChange={(event) => {
              const name = event.target.value;
              const rest = { ...current };
              delete rest.variable;
              if (!name) {
                if (!rest.entity) {
                  delete rest.op;
                  delete rest.value;
                }
                return save(rest);
              }
              const chosen = variables.find((item) => item.name === name)!;
              save({ ...rest, variable: name, op: "==", value: chosen.type === "bool" ? true : chosen.type === "choice" ? chosen.options[0] : 1 });
            }}
          >
            <option value="">Toujours</option>
            {variables.map((item) => <option key={item.name} value={item.name}>{item.label}</option>)}
          </select>
          {variable && (
            <div className="flex gap-1.5">
              <select className={`${control} w-auto`} aria-label="Comparaison" value={current.op ?? "=="} onChange={(event) => save({ ...current, op: event.target.value as Condition["op"] })}>
                {(variable.type === "number" ? OPERATORS.filter(([value]) => !["empty", "not_empty"].includes(value)) : OPERATORS.slice(0, 2)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <span className="min-w-0 flex-1">
                {variable.type === "bool" ? (
                  <select className={control} aria-label="Valeur" value={String(current.value ?? true)} onChange={(event) => save({ ...current, value: event.target.value === "true" })}>
                    <option value="true">oui</option>
                    <option value="false">non</option>
                  </select>
                ) : variable.type === "choice" ? (
                  <select className={control} aria-label="Valeur" value={String(current.value ?? "")} onChange={(event) => save({ ...current, value: event.target.value })}>
                    {variable.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : (
                  <LazyInput type="number" value={String(current.value ?? 0)} onCommit={(value) => save({ ...current, value: Number(value) })} />
                )}
              </span>
            </div>
          )}
        </div>
      )}
      {profiles.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[13px] text-ink-muted">Pour les profils (aucun coché : tous)</span>
          {profiles.map((profile) => (
            <label key={profile.id} className="flex items-center gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                checked={current.profiles?.includes(profile.id) ?? false}
                onChange={(event) => {
                  const list = new Set(current.profiles ?? []);
                  if (event.target.checked) list.add(profile.id);
                  else list.delete(profile.id);
                  save({ ...current, profiles: [...list] });
                }}
              />
              {profile.name}
            </label>
          ))}
        </div>
      )}
      {model.entities.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ink-muted">Seulement si une donnée…</span>
          <select
            className={control}
            aria-label="Donnée de la condition"
            value={current.entity && current.field ? `${current.entity}.${current.field}` : ""}
            onChange={(event) => {
              const [entityName, field] = event.target.value.split(".");
              if (!entityName) {
                const rest = { ...current };
                delete rest.entity;
                delete rest.field;
                delete rest.op;
                delete rest.value;
                return save(rest);
              }
              save({ ...current, entity: entityName, field, op: current.op ?? "==" });
            }}
          >
            <option value="">Toujours</option>
            {model.entities.map((item) => (
              <optgroup key={item.name} label={item.label}>
                {item.fields.map((field) => (
                  <option key={field.name} value={`${item.name}.${field.name}`}>
                    {field.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {current.entity && current.field && (
            <div className="flex gap-1.5">
              <select className={`${control} w-auto`} aria-label="Comparaison" value={current.op ?? "=="} onChange={(event) => save({ ...current, op: event.target.value as Condition["op"] })}>
                {OPERATORS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {current.op !== "empty" && current.op !== "not_empty" && (
                <span className="min-w-0 flex-1">
                  {fields.find((field) => field.name === current.field)?.options?.length ? (
                    <select className={control} aria-label="Valeur" value={String(current.value ?? "")} onChange={(event) => save({ ...current, value: event.target.value })}>
                      <option value="">…</option>
                      {fields.find((field) => field.name === current.field)!.options!.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <LazyInput value={String(current.value ?? "")} placeholder="Valeur" onCommit={(value) => save({ ...current, value })} />
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {!profiles.length && !model.entities.length && !variables.length && <p className="text-[13px] text-ink-muted">Toujours. Ajoutez des profils, des données ou des variables pour poser une condition.</p>}
    </Section>
  );
}

function isHidden(root: PNode | null, id: string): boolean {
  let hidden = false;
  walk(root, (child) => {
    if (child.id === id && child.layout_hidden) hidden = true;
  });
  return hidden;
}
