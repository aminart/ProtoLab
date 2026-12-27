import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Atom, Boxes, Check, ClipboardCopy, Component, Library, Loader2, MousePointerClick, Plus, RotateCcw, Search, Shapes, Undo2, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ComponentChange, ComponentItem, ComponentStateRow, ComponentsView } from "../../lib/types";
import { Player, ScaledFrame } from "../../player/Player";
import { applyLook, type ComponentSetting } from "../../player/components";
import type { Model, PNode, Screen, Variant } from "../../player/types";
import { adaptVariant, sameProps } from "../../player/variants";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorBoundary } from "../ErrorBoundary";
import { useToast } from "../Toasts";

const LEVELS = [
  ["organism", "Organismes", Boxes],
  ["molecule", "Molécules", Shapes],
  ["atom", "Atomes", Atom],
] as const;
const LEVEL_LABEL = { atom: "Atome", molecule: "Molécule", organism: "Organisme" } as const;
const ANIMATIONS = [
  ["none", "Aucune"],
  ["soft", "Douce"],
  ["dynamic", "Dynamique"],
] as const;
const PROPERTIES: { key: string; label: string; kind: "color" | "px" | "text" | "weight" | "opacity" }[] = [
  { key: "backgroundColor", label: "Fond", kind: "color" },
  { key: "color", label: "Couleur du texte", kind: "color" },
  { key: "borderColor", label: "Bordure", kind: "color" },
  { key: "borderWidth", label: "Épaisseur de bordure", kind: "px" },
  { key: "borderRadius", label: "Arrondi", kind: "px" },
  { key: "padding", label: "Marge interne", kind: "text" },
  { key: "gap", label: "Espacement", kind: "px" },
  { key: "fontSize", label: "Taille du texte", kind: "px" },
  { key: "fontWeight", label: "Graisse", kind: "weight" },
  { key: "opacity", label: "Opacité", kind: "opacity" },
  { key: "boxShadow", label: "Ombre", kind: "text" },
];

const TEXT_PROPERTIES = ["color", "fontSize", "fontWeight", "opacity"];

type Styles = Record<string, Record<string, string>>;

/**
 * La bibliothèque du prototype : chaque composant (bouton, champ, carte, composant personnalisé…)
 * réglé une fois pour toutes ses instances — la variante de chaque état, l'animation entre états
 * et les retouches d'apparence, sans réimporter Figma.
 */
export function ComponentsPanel({ projectId, model, onChanged }: { projectId: string; model: Model; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [view, setView] = useState<ComponentsView | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    api.components(projectId).then((loaded) => {
      if (cancelled) return;
      setView(loaded);
      setCurrent((key) => key ?? (loaded.items.find((entry) => entry.used) ?? loaded.items[0])?.key ?? null);
    }).catch((error: Error) => toast("error", error.message));
    return () => {
      cancelled = true;
    };
  }, [projectId, toast]);

  const change = useCallback(async (key: string, update: ComponentChange) => {
    setBusy(true);
    try {
      setView(await api.updateComponent(projectId, key, update));
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }, [projectId, onChanged, toast]);

  if (!view) {
    return (
      <div className="flex flex-1 items-center justify-center p-10 text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      </div>
    );
  }
  if (!view.items.length) {
    return (
      <div className="flex flex-1 items-start justify-center bg-surface-2 p-10">
        <div className="max-w-md text-center">
          <Component className="mx-auto h-8 w-8 text-ink-subtle" aria-hidden />
          <p className="mt-3 font-semibold text-ink">Aucun composant dans les maquettes</p>
          <p className="hint mt-1">Les instances de composants Figma des écrans apparaissent ici. Importez la bibliothèque pour retrouver leurs états (survol, erreur, désactivé…).</p>
        </div>
      </div>
    );
  }
  const item = view.items.find((entry) => entry.key === current) ?? view.items[0];
  const words = query.trim().toLowerCase();
  const matching = (entry: ComponentItem) => !words || entry.name.toLowerCase().includes(words) || entry.kind_label.toLowerCase().includes(words);
  const groups = [
    ...LEVELS.map(([level, label, Icon]) => ({ id: level, label, Icon, items: view.items.filter((entry) => entry.used && entry.level === level && matching(entry)) })),
    { id: "library", label: "Bibliothèque · pas encore utilisés", Icon: Library, items: view.items.filter((entry) => !entry.used && matching(entry)) },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <nav className="border-b border-line bg-surface lg:w-[280px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r" aria-label="Composants">
        <div className="border-b border-line px-4 py-3">
          <h1 className="text-base font-bold text-ink">Composants</h1>
          <p className="hint mt-0.5">Réglés une fois, appliqués à toutes les instances.</p>
          <label className="relative mt-2 block">
            <span className="sr-only">Chercher un composant</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
            <input className="input-area h-9 py-0 pl-8 text-[13px]" placeholder="Chercher…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
        </div>
        {groups.map(({ id: level, label, Icon, items }) => {
          if (!items.length) return null;
          return (
            <section key={level} className="px-2 py-2">
              <h2 className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {label}
              </h2>
              <ul>
                {items.map((entry) => {
                  const ok = entry.reviewed || !entry.missing_states.length;
                  return (
                    <li key={entry.key}>
                      <button
                        type="button"
                        aria-current={entry.key === item.key ? "true" : undefined}
                        onClick={() => setCurrent(entry.key)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left ${entry.key === item.key ? "bg-accent-soft" : "hover:bg-surface-3"}`}
                      >
                        <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? "bg-success" : "bg-warning"}`} aria-label={ok ? "Réglé" : "À vérifier"} />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-medium ${entry.key === item.key ? "text-accent-ink" : "text-ink"}`}>{entry.name}</span>
                          <span className="block truncate text-[12px] text-ink-muted">
                            {entry.kind_label}{entry.used ? ` · ×${entry.count}` : ""}
                            {entry.overrides > 0 && ` · ${plural(entry.overrides, "retouche", "retouches")}`}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </nav>
      <ComponentSheet key={item.key} item={item} view={view} model={model} busy={busy} onChange={(update) => change(item.key, update)} onOpen={setCurrent} />
    </div>
  );
}

function ComponentSheet({ item, view, model, busy, onChange, onOpen }: {
  item: ComponentItem;
  view: ComponentsView;
  model: Model;
  busy: boolean;
  onChange: (update: ComponentChange) => Promise<void>;
  onOpen: (key: string) => void;
}) {
  const toast = useToast();
  const [stateId, setStateId] = useState("rest");
  const [layer, setLayer] = useState("");
  const [styles, setStyles] = useState<Record<string, Styles>>(() => Object.fromEntries(item.states.map((row) => [row.id, row.style])));
  const [confirmReset, setConfirmReset] = useState(false);
  const [newState, setNewState] = useState<{ name: string; trigger: "click" | "hover" } | null>(null);
  const timer = useRef<number | null>(null);
  const state = item.states.find((row) => row.id === stateId) ?? item.states[0];

  useEffect(() => {
    setStyles(Object.fromEntries(item.states.map((row) => [row.id, row.style])));
  }, [item]);

  // The setting as it is being edited: the previews follow each change before it is saved.
  const setting: ComponentSetting = useMemo(() => ({
    kind: item.kind,
    animation: item.animation,
    states: Object.fromEntries(item.states.map((row) => [row.id, { props: row.props, style: styles[row.id] ?? {} }])),
    click: item.states.find((row) => row.custom && row.trigger === "click" && row.props)?.id,
    hover: item.states.find((row) => row.custom && row.trigger === "hover" && row.props)?.id,
  }), [item, styles]);

  const saveStyle = (next: Styles) => {
    setStyles((current) => ({ ...current, [state.id]: next }));
    if (timer.current) window.clearTimeout(timer.current);
    const id = state.id;
    timer.current = window.setTimeout(() => void onChange({ states: { [id]: { style: next } } }), 450);
  };
  const layerInfo = item.layers.find((entry) => entry.path === layer) ?? item.layers[0];
  const own = styles[state.id]?.[layer] ?? {};
  const inherited = state.id !== "rest" ? styles.rest?.[layer] ?? {} : {};
  const setValue = (property: string, value: string | null) => {
    const layerStyle = { ...(styles[state.id]?.[layer] ?? {}) };
    if (value === null || value === "") delete layerStyle[property];
    else layerStyle[property] = value;
    const next = { ...(styles[state.id] ?? {}) };
    if (Object.keys(layerStyle).length) next[layer] = layerStyle;
    else delete next[layer];
    saveStyle(next);
  };
  const differences = item.report ? item.report.split("\n").slice(1) : [];
  const kinds = Object.entries(view.kinds);
  const variantLabel = (props: Record<string, string>) => Object.entries(props).map(([key, value]) => `${key}=${value}`).join(", ");

  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface-2">
      <header className="border-b border-line bg-surface px-6 py-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-ink">{item.name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-muted">
              <span className="chip">{LEVEL_LABEL[item.level]}</span>
              {item.used ? (
                <span>Utilisé {plural(item.count, "fois", "fois")} sur {plural(item.screens.length, "écran", "écrans")}</span>
              ) : (
                <span className="chip chip-accent">Pas encore utilisé : réglé d’avance, il sera reconnu dès qu’un écran importé le contiendra</span>
              )}
              {!item.has_library && <span className="chip chip-warning">Sans bibliothèque : un seul aspect</span>}
            </p>
            {(item.parts.length > 0 || item.inside.length > 0) && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-muted">
                {item.parts.length > 0 && <>Contient :{item.part_keys.map((key, index) => <button key={key} type="button" className="chip chip-accent" onClick={() => onOpen(key)}>{item.parts[index]}</button>)}</>}
                {item.inside.length > 0 && <span className="ml-2">Utilisé dans : {item.inside.join(", ")}</span>}
              </p>
            )}
            {item.parts.length > 0 && <p className="hint mt-1">Les états de {item.name} pilotent ceux de ses composants ; un clic sur un composant intérieur agit d’abord sur lui.</p>}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-ink-muted">
            Type
            <select className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={item.kind} onChange={(event) => void onChange({ kind: event.target.value })}>
              {kinds.map(([value, label]) => <option key={value} value={value}>{label}{item.kind_auto && value === item.kind ? " (détecté)" : ""}</option>)}
            </select>
          </label>
          <div className="inline-flex h-9 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Animation entre états">
            {ANIMATIONS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={item.animation === value} onClick={() => void onChange({ animation: value })}
                className={`rounded-lg px-3 text-[13px] font-medium ${item.animation === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className={`btn-sm ${item.reviewed ? "btn-soft" : "btn-secondary"}`} aria-pressed={item.reviewed} onClick={() => void onChange({ reviewed: !item.reviewed })}>
            <Check className="h-4 w-4" aria-hidden />
            {item.reviewed ? "Vérifié" : "Marquer vérifié"}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-surface px-6" role="tablist" aria-label="États">
        {item.states.map((row) => (
          <button key={row.id} type="button" role="tab" aria-selected={row.id === state.id} onClick={() => setStateId(row.id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium ${row.id === state.id ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${row.props || Object.keys(styles[row.id] ?? {}).length || row.id === "rest" ? "bg-success" : "bg-line-strong"}`} aria-hidden />
            {row.name}
            {row.custom && <span className="text-[11px] text-ink-subtle">({row.trigger === "hover" ? "survol" : "clic"})</span>}
          </button>
        ))}
        {item.kind !== "none" && (newState ? (
          <form className="ml-2 flex items-center gap-1 py-1.5" onSubmit={(event) => {
            event.preventDefault();
            if (!newState.name.trim()) return;
            void onChange({ custom_states: [...item.custom_states, { name: newState.name.trim(), trigger: newState.trigger }] });
            setNewState(null);
          }}>
            <input autoFocus aria-label="Nom de l’état" className="input-area h-8 w-36 py-0 text-[13px]" placeholder="Déplié, Favori…" value={newState.name} onChange={(event) => setNewState({ ...newState, name: event.target.value })} />
            <select aria-label="Déclencheur" className="input-area h-8 min-h-0 w-auto py-0 text-[13px]" value={newState.trigger} onChange={(event) => setNewState({ ...newState, trigger: event.target.value as "click" | "hover" })}>
              <option value="click">au clic</option>
              <option value="hover">au survol</option>
            </select>
            <button type="submit" className="nn-icon-btn h-8 w-8" aria-label="Ajouter l’état"><Check className="h-4 w-4" aria-hidden /></button>
            <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Annuler" onClick={() => setNewState(null)}><X className="h-4 w-4" aria-hidden /></button>
          </form>
        ) : (
          <button type="button" className="btn-ghost btn-sm ml-1" onClick={() => setNewState({ name: "", trigger: "click" })}>
            <Plus className="h-4 w-4" aria-hidden />
            État
          </button>
        ))}
      </div>

      <div className="grid gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Preview title={`Aperçu · ${state.name}`} hint="L’état tel qu’il s’affichera dans toutes les instances.">
              <StaticPreview item={item} model={model} setting={setting} state={state} />
            </Preview>
            <Preview title="Essayez-moi" hint="Survolez, cliquez : les états et l’animation réglés ici." icon={<MousePointerClick className="h-4 w-4" aria-hidden />}>
              <LivePreview item={item} model={model} setting={setting} />
            </Preview>
          </div>

          <div className="card p-4">
            <h3 className="text-sm font-bold text-ink">Variante de l’état « {state.name} »</h3>
            {item.has_library ? (
              <>
                <select
                  className="input-area mt-2 text-[13px]"
                  aria-label={`Variante de l’état ${state.name}`}
                  value={state.auto ? "auto" : state.props ? JSON.stringify(state.props) : "none"}
                  onChange={(event) => {
                    const value = event.target.value;
                    void onChange({ states: { [state.id]: { props: value === "auto" ? "auto" : value === "none" ? null : JSON.parse(value) } } });
                  }}
                >
                  <option value="auto">Trouvée par son nom{state.auto && state.props ? ` : ${variantLabel(state.props)}` : state.auto ? " : aucune" : ""}</option>
                  {item.variants.map((props) => <option key={JSON.stringify(props)} value={JSON.stringify(props)}>{variantLabel(props)}</option>)}
                  <option value="none">Aucune variante (seulement l’apparence ci-contre)</option>
                </select>
                <p className="hint mt-2">
                  {state.id === "rest" ? "L’aspect de départ des instances." : state.custom ? `S’active ${state.trigger === "hover" ? "au survol" : "au clic, et se désactive au clic suivant"}.` : "Choisie une fois, elle s’applique à toutes les instances."}
                </p>
              </>
            ) : (
              <p className="hint mt-2">Importez la bibliothèque qui contient ce composant pour retrouver ses variantes. En attendant, réglez l’apparence de chaque état ci-contre.</p>
            )}
            {state.custom && (
              <button type="button" className="btn-ghost btn-sm mt-2 text-danger-text" onClick={() => void onChange({ custom_states: item.custom_states.filter((entry) => entry.id !== state.id) })}>
                <X className="h-4 w-4" aria-hidden />
                Supprimer cet état
              </button>
            )}
          </div>

          <div className="card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex-1 text-sm font-bold text-ink">Écarts avec Figma {differences.length > 0 && <span className="font-normal text-ink-muted">({differences.length})</span>}</h3>
              <button type="button" className="btn-ghost btn-sm" disabled={!differences.length} onClick={() => {
                void navigator.clipboard?.writeText(item.report).then(() => toast("success", "Liste copiée : collez-la dans Figma ou dans un ticket."), () => toast("error", "Copie impossible : sélectionnez la liste à la main."));
              }}>
                <ClipboardCopy className="h-4 w-4" aria-hidden />
                Liste à reporter dans Figma
              </button>
              <button type="button" className="btn-ghost btn-sm" disabled={!differences.length && !item.states.some((row) => !row.auto)} onClick={() => setConfirmReset(true)}>
                <RotateCcw className="h-4 w-4" aria-hidden />
                Revenir à Figma
              </button>
            </div>
            {differences.length ? (
              <ul className="mt-2 space-y-1 text-[13px] text-ink-body">
                {differences.map((line) => <li key={line} className="rounded-md bg-surface-3 px-2.5 py-1.5">{line.replace(/^- /, "")}</li>)}
              </ul>
            ) : (
              <p className="hint mt-2">Aucune retouche : le composant est tel que dans Figma.</p>
            )}
          </div>
        </div>

        <aside className="card h-fit p-4" aria-label="Apparence">
          <h3 className="text-sm font-bold text-ink">Apparence · {state.name}</h3>
          <p className="hint mt-0.5">{state.id === "rest" ? "S’applique à tous les états" : "S’ajoute à l’apparence du repos pour cet état"}, sans réimporter Figma.</p>
          <label className="mt-3 block text-[13px] font-medium text-ink">
            Calque
            <select className="input-area mt-1 text-[13px]" value={layer} onChange={(event) => setLayer(event.target.value)}>
              {item.layers.map((entry) => (
                <option key={entry.path} value={entry.path}>
                  {"  ".repeat(entry.depth)}{entry.path === "" ? `${item.name} (composant)` : entry.name}{entry.text ? ` — « ${entry.text} »` : ""}{Object.keys(styles[state.id]?.[entry.path] ?? {}).length ? " •" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-3 space-y-2.5">
            {PROPERTIES.filter((property) => (layerInfo?.type === "text" ? TEXT_PROPERTIES.includes(property.key) : !["color", "fontSize", "fontWeight"].includes(property.key))).map((property) => (
              <PropertyRow
                key={`${state.id}:${layer}:${property.key}`}
                property={property}
                figma={(state.id === "rest" ? undefined : item.state_layers[state.id]?.[layer]?.[property.key]) ?? layerInfo?.style[property.key]}
                inherited={inherited[property.key]}
                value={own[property.key]}
                onChange={(value) => setValue(property.key, value)}
              />
            ))}
          </div>
          {busy && <p className="hint mt-3 flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Enregistrement…</p>}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title={`Revenir à Figma pour ${item.name} ?`}
        confirmLabel="Revenir à Figma"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          void onChange({ reset: true });
        }}
      >
        <p>Les retouches d’apparence et les variantes choisies à la main sont retirées : chaque état reprend la variante trouvée par son nom. Le type, l’animation et les états personnalisés restent.</p>
      </ConfirmDialog>
    </section>
  );
}

function PropertyRow({ property, figma, inherited, value, onChange }: {
  property: (typeof PROPERTIES)[number];
  figma?: string;
  inherited?: string;
  value?: string;
  onChange: (value: string | null) => void;
}) {
  const shown = value ?? inherited ?? figma ?? "";
  const changed = value !== undefined;
  const id = `prop-${property.key}`;
  const number = parseFloat(shown) || 0;
  let control: ReactNode;
  if (property.kind === "color") {
    const hex = /^#[0-9a-f]{6}$/i.test(shown) ? shown : "#ffffff";
    control = (
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${property.label} (pipette)`} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-line bg-surface p-0.5" value={hex} onChange={(event) => onChange(event.target.value.toUpperCase())} />
        <input id={id} className="input-area h-8 py-0 text-[13px]" value={shown} placeholder="—" onChange={(event) => onChange(event.target.value)} />
      </div>
    );
  } else if (property.kind === "px") {
    control = (
      <div className="flex items-center gap-2">
        <input type="range" min={0} max={property.key === "fontSize" ? 48 : 40} aria-label={property.label} className="min-w-0 flex-1 accent-[var(--nn-accent,#1d4ed8)]" value={number} onChange={(event) => onChange(`${event.target.value}px`)} />
        <input id={id} className="input-area h-8 w-[72px] py-0 text-[13px]" value={shown} placeholder="—" onChange={(event) => onChange(event.target.value)} />
      </div>
    );
  } else if (property.kind === "weight") {
    control = (
      <select id={id} className="input-area h-8 min-h-0 py-0 text-[13px]" value={shown} onChange={(event) => onChange(event.target.value)}>
        <option value="">—</option>
        {["300", "400", "500", "600", "700", "800"].map((weight) => <option key={weight} value={weight}>{weight}</option>)}
      </select>
    );
  } else if (property.kind === "opacity") {
    control = (
      <div className="flex items-center gap-2">
        <input type="range" min={0} max={1} step={0.05} aria-label={property.label} className="min-w-0 flex-1" value={shown === "" ? 1 : number} onChange={(event) => onChange(event.target.value)} />
        <span className="w-10 text-right text-[13px] text-ink-muted">{Math.round((shown === "" ? 1 : number) * 100)} %</span>
      </div>
    );
  } else {
    control = <input id={id} className="input-area h-8 py-0 text-[13px]" value={shown} placeholder="—" onChange={(event) => onChange(event.target.value)} />;
  }
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="flex-1 text-[12px] font-medium text-ink-muted">
          {changed && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" aria-label="Modifié" />}
          {property.label}
        </label>
        {changed && (
          <button type="button" className="inline-flex items-center gap-1 text-[11px] text-accent" onClick={() => onChange(null)} title={figma ? `Figma : ${figma}` : "Valeur de Figma"}>
            <Undo2 className="h-3 w-3" aria-hidden />
            Figma{figma ? ` : ${figma}` : ""}
          </button>
        )}
      </div>
      <div className="mt-1">{control}</div>
    </div>
  );
}

function Preview({ title, hint, icon, children }: { title: string; hint: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-4 py-2.5">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">{icon}{title}</h3>
        <p className="hint">{hint}</p>
      </div>
      <div className="flex min-h-[160px] items-center justify-center bg-[#FFFFFF] p-2"><div className="w-full"><ErrorBoundary fallback={<p className="p-4 text-center text-[13px] text-[#475467]">Aperçu indisponible pour ce composant.</p>}>{children}</ErrorBoundary></div></div>
    </div>
  );
}

/** The instance, alone, without its place in the screen. */
export function standalone(instance: PNode): PNode {
  const style = { ...instance.style };
  for (const key of ["position", "left", "top", "right", "bottom", "margin", "alignSelf", "flex", "flexGrow"]) delete style[key];
  if (style.width === "100%" || !style.width) style.width = "240px";
  return { ...instance, style, nav: undefined };
}

export function previewModel(model: Model, root: PNode, setting: ComponentSetting | null, key: string, libraryVariants?: Variant[]): Model {
  const width = Math.min(parseFloat(root.style.width ?? "320") || 320, 560) + 48;
  const height = Math.min(parseFloat(root.style.height ?? "120") || 120, 600) + 48;
  const screen: Screen = {
    id: "__component", name: "Composant", module: "", kind: "figma", width, height, links: [], behaviors: {}, groups: [],
    root: { id: "__wrap", name: "Aperçu", type: "box", style: { display: "flex", alignItems: "center", justifyContent: "center", padding: "24px", width: `${width}px`, minHeight: `${height}px`, boxSizing: "border-box", backgroundColor: "#FFFFFF" }, children: [root] },
  };
  return {
    ...model, start: screen.id, screens: [screen], modules: [],
    variants: libraryVariants ? { ...(model.variants ?? {}), [key]: libraryVariants } : model.variants,
    components: setting ? { ...(model.components ?? {}), [key]: setting } : model.components,
  };
}

function StaticPreview({ item, model, setting, state }: { item: ComponentItem; model: Model; setting: ComponentSetting; state: ComponentStateRow }) {
  const shown = useMemo(() => {
    let node = standalone(item.instance);
    const variant = state.props ? (item.library_variants ?? model.variants?.[item.key] ?? []).find((entry) => sameProps(entry.props, state.props!)) : undefined;
    if (variant) node = adaptVariant(variant, node, state.id === "error" ? "Message d’erreur" : null).node;
    node = applyLook(node, { ...setting, animation: "none" }, state.id, state.id === "pressed" && !state.props);
    // Drawn as is: no component, so the player changes nothing.
    return { ...node, component: undefined, role: undefined };
  }, [item, model, setting, state]);
  const preview = useMemo(() => previewModel(model, shown, null, item.key), [model, shown, item.key]);
  return (
    <div className="pointer-events-none" aria-hidden>
      <ScaledFrame width={preview.screens[0].width}>
        <Player key={JSON.stringify(state.id)} model={preview} initialScreen="__component" mode="edit" />
      </ScaledFrame>
    </div>
  );
}

function LivePreview({ item, model, setting }: { item: ComponentItem; model: Model; setting: ComponentSetting }) {
  const preview = useMemo(() => previewModel(model, standalone(item.instance), setting, item.key, item.library_variants), [model, item, setting]);
  return (
    <ScaledFrame width={preview.screens[0].width}>
      <Player model={preview} initialScreen="__component" mode="test" />
    </ScaledFrame>
  );
}
