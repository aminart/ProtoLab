import { useEffect, useMemo, useState } from "react";
import { Check, Code2, Link2, Link2Off, Plus, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { TEMPLATE } from "../../lib/reactFiles";
import type { FigmaComponent, ReactComponentInfo, ReactLink, ReactProp, ReactView } from "../../lib/types";
import { Player, ScaledFrame } from "../../player/Player";
import ReactFrame, { type PropValue } from "../../player/ReactFrame";
import type { Model, PropRule, ReactBundle } from "../../player/types";
import { layerIndex, norm } from "../../player/variants";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorBoundary } from "../ErrorBoundary";
import { useToast } from "../Toasts";
import { BusyButton } from "../ui";
import { previewModel, standalone } from "./componentPreview";
import { PropField, Row, startProps } from "./BlockSettings";

const FIELD = "input-area h-9 min-h-0 py-0 text-[13px]";
const settable = (prop: ReactProp) => prop.type !== "function" && prop.type !== "other";
export const propsOf = (component: ReactComponentInfo): ReactProp[] => [...component.props, ...(component.extra ?? [])];

/** Where a Figma component stands with React; no label when nothing is proposed. */
export function statusOf(item: FigmaComponent, view: ReactView): { label: string; tone: string } {
  const link = view.links[item.key];
  if (link?.component && view.components.some((component) => component.id === link.component)) return { label: "Relié", tone: "chip-success" };
  if (link && link.component === null) return { label: "Calques Figma", tone: "" };
  return item.suggestion ? { label: "À confirmer", tone: "chip-warning" } : { label: "À relier", tone: "" };
}

export function SourceEditor({ projectId, path, known, busy, onSave }: { projectId: string; path: string | null; known: string[]; busy: boolean; onSave: (path: string, source: string) => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState(path ?? "MonBouton.tsx");
  const [source, setSource] = useState<string | null>(path ? null : TEMPLATE);
  useEffect(() => {
    if (path) api.reactSource(projectId, path).then((file) => setSource(file.source)).catch((error: Error) => toast("error", error.message));
  }, [projectId, path, toast]);
  const taken = !path && known.includes(name.trim());
  return (
    <section className="card flex flex-col gap-3 p-5">
      <h2 className="text-lg font-bold text-ink">{path ? path : "Écrire un composant"}</h2>
      {!path && (
        <Row label="Nom du fichier"><input className={FIELD} value={name} onChange={(event) => setName(event.target.value)} /></Row>
      )}
      <textarea aria-label="Code du composant" spellCheck={false} className="input-area min-h-[420px] font-mono text-[13px] leading-normal" value={source ?? ""} disabled={source === null} onChange={(event) => setSource(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Tab" || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const area = event.currentTarget;
          area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
          setSource(area.value);
        }} />
      <p className="hint">Les propriétés sont lues dans les types du composant. React est disponible ; les autres paquets npm ne le sont pas.</p>
      {taken && <p className="text-[13px] text-danger-text">Un fichier porte déjà ce nom.</p>}
      <BusyButton className="btn-primary self-start" busy={busy} disabled={busy || source === null || !name.trim() || taken}
        onClick={() => void onSave(path ?? (/\.[a-z]+$/i.test(name.trim()) ? name.trim() : `${name.trim()}.tsx`), source ?? "")}>
        Enregistrer
      </BusyButton>
    </section>
  );
}

function Stage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card flex min-w-0 flex-1 flex-col overflow-hidden">
      <h3 className="border-b border-line px-4 py-2.5 text-sm font-bold text-ink">{title}</h3>
      <div className="flex min-h-[140px] flex-1 items-center justify-center overflow-hidden bg-[#FFFFFF] p-5 text-[#101828]">
        <ErrorBoundary fallback={<p className="text-[13px] text-[#475467]">Aperçu indisponible.</p>}>{children}</ErrorBoundary>
      </div>
    </div>
  );
}

function Live({ bundle, component, props, font }: { bundle: ReactBundle; component: string; props: Record<string, PropValue>; font: string }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [bundle, component, props]);
  return (
    <div className="flex w-full max-w-[420px] flex-col gap-2">
      <ReactFrame bundle={bundle} component={component} props={props} font={font} fallback={<p className="text-[13px] text-[#475467]">{error ? "" : "Chargement…"}</p>} onError={setError} />
      {error && <p role="alert" className="rounded-md bg-[#FEF3F2] px-2.5 py-2 text-[13px] text-[#B42318]">{error}</p>}
    </div>
  );
}

export function ReactComponentSheet({ component, bundle, model, busy, onSource, onProps }: {
  component: ReactComponentInfo;
  bundle: ReactBundle;
  model: Model;
  busy: boolean;
  onSource: () => void;
  onProps: (props: ReactProp[]) => Promise<unknown>;
}) {
  const props = propsOf(component);
  const [values, setValues] = useState<Record<string, PropValue>>(() => startProps({ ...component, props }));
  const [added, setAdded] = useState<{ name: string; type: ReactProp["type"]; values: string } | null>(null);
  const hidden = props.filter((prop) => !settable(prop));
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold text-ink">{component.name}</h2>
          <p className="hint truncate">{component.file}</p>
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={onSource}><Code2 className="h-4 w-4" aria-hidden />Modifier le code</button>
      </div>
      <Stage title="Aperçu"><Live bundle={bundle} component={component.id} props={values} font={model.theme.font} /></Stage>
      <section className="card flex flex-col gap-3 p-5">
        <h3 className="text-sm font-bold text-ink">Propriétés</h3>
        {!props.length && <p className="hint">Aucune n’a été trouvée dans le code. Ajoutez celles que vous voulez régler.</p>}
        {props.filter(settable).map((prop) => (
          <div key={prop.name} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <PropField prop={prop} value={values[prop.name]} onChange={(value) => {
                const next = { ...values };
                if (value === undefined) delete next[prop.name];
                else next[prop.name] = value;
                setValues(next);
              }} />
            </div>
            {component.extra?.some((item) => item.name === prop.name) && (
              <button type="button" className="nn-icon-btn h-7 w-7" aria-label={`Retirer la propriété ${prop.name}`} onClick={() => void onProps(component.extra!.filter((item) => item.name !== prop.name))}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
            )}
          </div>
        ))}
        {hidden.length > 0 && <p className="hint">Non réglables ici : {hidden.map((prop) => prop.name).join(", ")}. Ce que fait un clic se règle dans la vue Écrans.</p>}
        {added ? (
          <form className="flex flex-wrap items-center gap-2" onSubmit={async (event) => {
            event.preventDefault();
            await onProps([...(component.extra ?? []), { name: added.name.trim(), type: added.type, ...(added.type === "enum" ? { values: added.values.split(",").map((value) => value.trim()).filter(Boolean) } : {}) }]);
            setAdded(null);
          }}>
            <input autoFocus aria-label="Nom de la propriété" className={`${FIELD} w-[150px]`} placeholder="variant" value={added.name} onChange={(event) => setAdded({ ...added, name: event.target.value })} />
            <select aria-label="Type" className={`${FIELD} w-[150px]`} value={added.type} onChange={(event) => setAdded({ ...added, type: event.target.value as ReactProp["type"] })}>
              <option value="string">Texte</option>
              <option value="enum">Choix</option>
              <option value="boolean">Oui / non</option>
              <option value="number">Nombre</option>
            </select>
            {added.type === "enum" && <input aria-label="Valeurs, séparées par des virgules" className={`${FIELD} w-[220px]`} placeholder="primary, secondary" value={added.values} onChange={(event) => setAdded({ ...added, values: event.target.value })} />}
            <BusyButton type="submit" className="btn-primary btn-sm" busy={busy} disabled={busy || !added.name.trim() || (added.type === "enum" && !added.values.trim())}>Ajouter</BusyButton>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setAdded(null)}>Annuler</button>
          </form>
        ) : (
          <button type="button" className="btn-ghost btn-sm self-start" onClick={() => setAdded({ name: "", type: "string", values: "" })}><Plus className="h-4 w-4" aria-hidden />Ajouter une propriété</button>
        )}
      </section>
    </>
  );
}

/** The properties the React component gets for the instance shown: the same rules as in the player. */
function resolved(rules: Record<string, PropRule>, item: FigmaComponent): Record<string, PropValue> {
  const props: Record<string, PropValue> = {};
  const own = item.instance.component?.props ?? {};
  const layers = layerIndex(item.instance);
  for (const [name, rule] of Object.entries(rules)) {
    if (rule.from === "fixed") props[name] = rule.value;
    else if (rule.from === "text") {
      const text = layers.get(rule.layer)?.text;
      if (text !== undefined) props[name] = text;
    } else {
      const value = Object.entries(own).find(([key]) => norm(key) === norm(rule.prop))?.[1];
      const mapped = value === undefined ? undefined : Object.entries(rule.values).find(([key]) => norm(key) === norm(value))?.[1];
      if (mapped !== undefined) props[name] = mapped;
    }
  }
  return props;
}

export function LinkSheet({ item, view, bundle, model, busy, onLink, onUnlink }: {
  item: FigmaComponent;
  view: ReactView;
  bundle: ReactBundle;
  model: Model;
  busy: boolean;
  onLink: (link: ReactLink) => void;
  onUnlink: () => void;
}) {
  const saved = view.links[item.key];
  const known = saved?.component && view.components.some((entry) => entry.id === saved.component) ? saved : null;
  const [draft, setDraft] = useState<ReactLink>(known ?? item.suggestion ?? { component: null, props: {} });
  const [confirm, setConfirm] = useState(false);
  const component = view.components.find((entry) => entry.id === draft.component);
  const props = useMemo(() => resolved(draft.props, item), [draft, item]);
  const preview = useMemo(() => previewModel({ ...model, react: undefined }, { ...standalone(item.instance), react: undefined }, null, item.key), [model, item]);
  const changed = JSON.stringify(known) !== JSON.stringify(draft);
  const setRule = (name: string, rule: PropRule | null) => {
    const next = { ...draft.props };
    if (rule) next[name] = rule;
    else delete next[name];
    setDraft({ ...draft, props: next });
  };

  return (
    <>
      <div className="flex flex-col gap-4 md:flex-row">
        <Stage title="Dans Figma">
          <div className="pointer-events-none w-full" aria-hidden>
            <ScaledFrame width={preview.screens[0].width}><Player model={preview} initialScreen="__component" mode="edit" /></ScaledFrame>
          </div>
        </Stage>
        <Stage title={component ? `En React · ${component.name}` : "En React"}>
          {component ? <Live bundle={bundle} component={component.id} props={props} font={model.theme.font} /> : <p className="text-[13px] text-[#475467]">Choisissez un composant ci-dessous.</p>}
        </Stage>
      </div>
      <section className="card flex flex-col gap-4 p-5">
        {!view.components.length ? <p className="text-sm text-ink-muted">Importez ou écrivez d’abord un composant React : bouton « Ajouter », à gauche.</p> : (
          <Row label="Composant React">
            <select className={FIELD} value={draft.component ?? ""} onChange={(event) => {
              const id = event.target.value || null;
              setDraft(id === known?.component && known ? known : id === item.suggestion?.component && item.suggestion ? item.suggestion : { component: id, props: {} });
            }}>
              <option value="">Aucun</option>
              {view.components.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.id === item.suggestion?.component ? " (proposé)" : ""}</option>)}
            </select>
          </Row>
        )}
        {component && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 className="text-sm font-bold text-ink">D’où vient chaque propriété</h3>
            {propsOf(component).filter(settable).map((prop) => <RuleRow key={prop.name} prop={prop} item={item} rule={draft.props[prop.name]} onChange={(rule) => setRule(prop.name, rule)} />)}
            {!propsOf(component).filter(settable).length && <p className="hint">Ce composant n’a pas de propriété réglable.</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <BusyButton busy={busy} disabled={busy || !component || !changed} onClick={() => onLink(draft)}>
            {known && !changed ? <Check className="h-4 w-4" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
            {known ? (changed ? "Enregistrer la correspondance" : "Relié") : "Relier"}
          </BusyButton>
          {!known && saved?.component !== null && <button type="button" className="btn-secondary" disabled={busy} onClick={() => onLink({ component: null, props: {} })}>Garder les calques Figma</button>}
          {known && <button type="button" className="btn-ghost" disabled={busy} onClick={() => setConfirm(true)}><Link2Off className="h-4 w-4" aria-hidden />Retirer le lien</button>}
        </div>
      </section>
      <ConfirmDialog open={confirm} title="Retirer le lien ?" confirmLabel="Retirer le lien" onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); onUnlink(); }}>
        Les écrans montreront de nouveau les calques Figma de « {item.name} ». La correspondance des propriétés est perdue.
      </ConfirmDialog>
    </>
  );
}

function RuleRow({ prop, item, rule, onChange }: { prop: ReactProp; item: FigmaComponent; rule: PropRule | undefined; onChange: (rule: PropRule | null) => void }) {
  const source = !rule ? "" : rule.from === "prop" ? `prop:${rule.prop}` : rule.from === "text" ? `text:${rule.layer}` : "fixed";
  const textual = prop.type === "string" || prop.type === "node" || prop.type === "number";
  const start: PropValue = prop.type === "boolean" ? true : prop.type === "enum" ? prop.values?.[0] ?? "" : prop.type === "number" ? 0 : "";
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <Row label={prop.name}>
        <select className={FIELD} value={source} onChange={(event) => {
          const wanted = event.target.value;
          if (!wanted) return onChange(null);
          if (wanted === "fixed") return onChange({ from: "fixed", value: start });
          if (wanted.startsWith("text:")) return onChange({ from: "text", layer: wanted.slice(5) });
          const name = wanted.slice(5);
          onChange({ from: "prop", prop: name, values: Object.fromEntries((item.props[name] ?? []).map((value) => {
            const same = prop.values?.find((mine) => norm(String(mine)) === norm(value));
            return [value, prop.type === "boolean" ? /^(true|on|oui|yes)$/i.test(value) : prop.type === "enum" ? same ?? prop.values?.[0] ?? "" : value];
          })) });
        }}>
          <option value="">Valeur par défaut{prop.default !== undefined ? ` (${prop.default})` : ""}</option>
          {Object.keys(item.props).map((name) => <option key={name} value={`prop:${name}`}>Propriété Figma « {name} »</option>)}
          {textual && item.texts.map((text) => <option key={text.layer} value={`text:${text.layer}`}>Texte « {text.text.slice(0, 40)} »</option>)}
          <option value="fixed">Toujours la même valeur</option>
        </select>
      </Row>
      {rule?.from === "fixed" && <div className="pl-3"><PropField prop={{ ...prop, name: "Valeur", default: undefined }} value={rule.value} onChange={(value) => onChange({ from: "fixed", value: value ?? "" })} /></div>}
      {rule?.from === "prop" && (
        <div className="flex flex-col gap-1.5 pl-3">
          {(item.props[rule.prop] ?? []).map((value) => {
            const mapped = Object.entries(rule.values).find(([key]) => norm(key) === norm(value))?.[1];
            return <PropField key={value} prop={{ ...prop, name: value, default: undefined }} value={mapped} onChange={(next) => {
              const values = Object.fromEntries(Object.entries(rule.values).filter(([key]) => norm(key) !== norm(value)));
              onChange({ ...rule, values: next === undefined ? values : { ...values, [value]: next } });
            }} />;
          })}
        </div>
      )}
    </div>
  );
}
