import { useEffect, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import type { FreeBlock, FreeLayout, FreeScreen, FreeScreensView, PaletteItem, ReactComponentInfo, ReactProp } from "../../lib/types";
import { sameProps } from "../../player/variants";
import { KIND_LABEL, SIZES, groups, placeOf } from "./blocks";
import { layerLabel } from "./describe";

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

export function blockName(block: FreeBlock, view: FreeScreensView): string {
  if (block.kind === "component") return view.palette.find((item) => item.key === block.key)?.name ?? "Composant introuvable";
  if (block.kind === "react") return view.react.find((item) => item.id === block.component)?.name ?? "Composant introuvable";
  return (block.text || block.label || KIND_LABEL[block.kind]).slice(0, 60);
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

export function ScreenSettings({ screen, onChange, onDelete }: { screen: FreeScreen; onChange: (screen: FreeScreen, now?: boolean) => void; onDelete: () => void }) {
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

type Change = (update: Partial<FreeBlock>, now?: boolean) => void;

/** What a block shows and how it looks: its texts, its style, its variant, its properties. */
export function BlockLook({ block, view, onChange }: {
  block: FreeBlock;
  view: FreeScreensView;
  /** now: saved at once (a choice), else after a pause (typing). */
  onChange: Change;
}) {
  const item: PaletteItem | undefined = block.kind === "component" ? view.palette.find((entry) => entry.key === block.key) : undefined;
  const component = block.kind === "react" ? view.react.find((entry) => entry.id === block.component) : undefined;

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
    <div className="flex flex-col gap-3">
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
          <Row label="Couleur"><ColorField value={block.color} none="Par défaut" onChange={(color) => onChange({ color })} /></Row>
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
          {text("Nom du champ", "label")}
          {text("Texte d’exemple", "placeholder")}
          <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={Boolean(block.multiline)} onChange={(event) => onChange({ multiline: event.target.checked }, true)} />Sur plusieurs lignes</label>
        </>
      )}
      {block.kind === "checkbox" && text("Texte", "label")}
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
            <Row key={layer.layer} label={layerLabel(layer.name, item.texts.some((other) => /placeholder/i.test(other.name)))}>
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
    </div>
  );
}

/** Its size, and its place: in a group, or freely on the screen. */
export function BlockSize({ block, blocks, top, onChange, onParent, onPlace }: {
  block: FreeBlock;
  blocks: FreeBlock[];
  /** Directly on the screen (or in a layer of Figma), not in a group. */
  top: boolean;
  onChange: Change;
  /** Absent: the block stays where it is (moved with the mouse, or with « Monter » and « Descendre »). */
  onParent?: (parent: string | null) => void;
  onPlace: (free: boolean) => void;
}) {
  const boxes = onParent ? groups(blocks, block.id) : [];
  const parent = placeOf(blocks, block.id)?.parent ?? null;
  const width = typeof block.width === "number" ? "px" : block.width;
  const free = block.x !== undefined;
  return (
    <div className="flex flex-col gap-3">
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
      {top && (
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
          <select className={FIELD} value={parent ?? ""} onChange={(event) => onParent?.(event.target.value || null)}>
            <option value="">L’écran</option>
            {boxes.map((entry, index) => <option key={entry.id} value={entry.id}>{"– ".repeat(entry.depth)}Groupe {index + 1}</option>)}
          </select>
        </Row>
      )}
    </div>
  );
}
