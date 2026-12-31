import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, ClipboardCopy, Code2, Component, Library, Loader2, Palette, Pencil, Plus, RotateCcw, Search, Trash2, Undo2, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import { compileSource, importedReact, readyFiles, replacedFiles } from "../../lib/reactFiles";
import type { ComponentChange, ComponentItem, ComponentStateRow, ComponentsView, ReactView } from "../../lib/types";
import { Player, ScaledFrame } from "../../player/Player";
import { applyLook, type ComponentSetting } from "../../player/components";
import type { Model, ReactBundle } from "../../player/types";
import { adaptVariant, sameProps } from "../../player/variants";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorBoundary } from "../ErrorBoundary";
import { importMessage } from "../LibraryFiles";
import { MissingImports } from "../MissingImports";
import { DesignSystemSheet } from "../LibrariesPage";
import { useToast } from "../Toasts";
import { AddMenu } from "../ui";
import { LinkSheet, ReactComponentSheet, SourceEditor, propsOf, statusOf, type Start } from "./ReactSheets";
import { Fold } from "./Palette";
import { previewModel, standalone } from "./componentPreview";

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

/** Shown first; the others are folded. */
const MAIN_PROPERTIES = ["backgroundColor", "color", "borderColor", "borderRadius", "fontSize", "fontWeight"];
const TEXT_PROPERTIES = ["color", "fontSize", "fontWeight", "opacity"];

type Styles = Record<string, Record<string, string>>;

type Choice = { type: "figma"; key: string } | { type: "react"; id: string } | { type: "write"; path: string | null; start?: Start } | { type: "system" };
type Side = "look" | "react";

/**
 * Les composants du projet, ceux de Figma et ceux de React. Un composant Figma se règle une fois pour
 * toutes ses instances : son apparence (variante de chaque état, animation, retouches) ou le composant
 * React qui le remplace. Rien n'est relié sans validation.
 */
export function ComponentsPanel({ projectId, model, back, initial, llmReady, onSettings, onChanged, onRemoved }: { projectId: string; /** The button back to the screens. */ back: ReactNode; /** The component of Figma to open first. */ initial: string | null; model: Model; llmReady: boolean; onSettings: () => void; onChanged: () => Promise<void> | void; onRemoved: (message: string) => Promise<void> | void }) {
  const toast = useToast();
  const [view, setView] = useState<ComponentsView | null>(null);
  const [react, setReact] = useState<ReactView | null>(null);
  const [bundle, setBundle] = useState<ReactBundle | null>(null);
  const [choice, setChoice] = useState<Choice | null>(initial ? { type: "figma", key: initial } : null);
  // null: what suits the component, React once linked, its look otherwise.
  const [side, setSide] = useState<Side | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  const refreshReact = useCallback(async (loaded: ReactView) => {
    setBundle(await api.reactBundle(projectId));
    setReact(loaded);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.components(projectId), api.react(projectId), api.reactBundle(projectId)]).then(([components, loaded, files]) => {
      if (cancelled) return;
      setView(components);
      setReact(loaded);
      setBundle(files);
    }).catch((error: Error) => toast("error", error.message));
    return () => {
      cancelled = true;
    };
  }, [projectId, toast]);

  /** Runs a change, then shows it here and in the prototype. */
  const run = useCallback(async <T,>(task: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    try {
      const result = await task();
      await onChanged();
      return result;
    } catch (error) {
      toast("error", (error as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }, [onChanged, toast]);

  const changeLook = (key: string, update: ComponentChange) => run(async () => setView(await api.updateComponent(projectId, key, update)));
  const changeReact = (task: () => Promise<ReactView>) => run(async () => {
    const loaded = await task();
    await refreshReact(loaded);
    return loaded;
  });

  const importReact = (files: File[]) => changeReact(async () => {
    const { files: compiled, unread } = await readyFiles(files, react?.missing);
    const replaced = replacedFiles(react?.files.map((file) => file.path) ?? [], compiled.map((file) => file.path));
    const loaded = await api.addReactFiles(projectId, compiled);
    if (unread) toast("error", unread);
    else void onRemoved(`${importedReact(compiled.length, loaded.components.filter((entry) => !entry.shared).length)} ${replaced}`.trim());
    return loaded;
  });
  const importLibrary = (files: File[]) => run(async () => {
    const result = (await api.uploadLibrary(projectId, files)) as { import_errors?: { file: string; message: string }[]; imported?: number };
    const message = importMessage(result.imported ?? files.length, result.import_errors);
    toast(message.tone, message.text);
    setView(await api.components(projectId));
    await refreshReact(await api.react(projectId));
  });

  if (!view || !react) {
    return (
      <div className="flex flex-1 items-center justify-center p-10 text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Chargement" />
      </div>
    );
  }

  const words = query.trim().toLowerCase();
  const matching = (entry: ComponentItem) => !words || entry.name.toLowerCase().includes(words) || entry.kind_label.toLowerCase().includes(words);
  const used = view.items.filter((entry) => entry.used && matching(entry));
  const unused = view.items.filter((entry) => !entry.used && matching(entry));
  const reacts = react.components.filter((entry) => !words || entry.name.toLowerCase().includes(words));

  const known = choice?.type === "figma" ? view.items.some((entry) => entry.key === choice.key) : choice?.type === "react" ? react.components.some((entry) => entry.id === choice.id) : choice !== null;
  const first = view.items.find((entry) => entry.used) ?? view.items[0];
  const current: Choice | null = known ? choice : first ? { type: "figma", key: first.key } : react.components.length ? { type: "react", id: react.components[0].id } : null;
  const item = current?.type === "figma" ? view.items.find((entry) => entry.key === current.key) : undefined;
  const component = current?.type === "react" ? react.components.find((entry) => entry.id === current.id) : undefined;
  const figma = item && react.figma.find((entry) => entry.key === item.key);
  const status = figma && statusOf(figma, react);
  const linkedTo = item && react.components.find((entry) => entry.id === react.links[item.key]?.component);
  const shownSide: Side = side ?? (linkedTo ? "react" : "look");
  const pick = (next: Choice) => {
    setChoice(next);
    setSide(null);
  };
  const row = (on: boolean) => `flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left ${on ? "bg-accent-soft" : "hover:bg-surface-3"}`;
  const heading = "flex items-center gap-1.5 px-2 py-1 text-[13px] font-medium text-ink-muted";

  const figmaRow = (entry: ComponentItem) => {
    const ok = entry.reviewed || !entry.missing_states.length;
    const on = entry.key === item?.key;
    const source = react.figma.find((other) => other.key === entry.key);
    const state = source && react.components.length ? statusOf(source, react) : null;
    return (
      <li key={entry.key}>
        <button type="button" aria-current={on ? "true" : undefined} onClick={() => pick({ type: "figma", key: entry.key })} className={row(on)}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? "bg-success" : "bg-warning"}`} role="img" aria-label={ok ? "Réglé" : "À vérifier"} title={ok ? "Réglé" : "Des états manquent : à vérifier"} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm font-medium ${on ? "text-accent-ink" : "text-ink"}`}>{entry.name}</span>
            <span className="block truncate text-[12px] text-ink-muted">
              {entry.kind_label}{entry.used ? ` · ×${entry.count}` : ""}
              {entry.overrides > 0 && ` · ${plural(entry.overrides, "retouche", "retouches")}`}
            </span>
          </span>
          {state?.label === "Relié" && <span className="chip chip-success shrink-0 px-2 py-0 text-[11px]">React</span>}
          {state?.label === "À confirmer" && <span className="chip chip-warning shrink-0 px-2 py-0 text-[11px]" title="Un composant React est proposé">React ?</span>}
        </button>
      </li>
    );
  };

  const sides = (
    <div className="inline-flex h-9 shrink-0 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Ce que l’on règle">
      {([["look", "Apparence"], ["react", "React"]] as const).map(([value, label]) => (
        <button key={value} type="button" aria-pressed={shownSide === value} onClick={() => setSide(value)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium ${shownSide === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>
          {label}
          {value === "react" && linkedTo && <Check className="h-3.5 w-3.5 text-success-text" aria-label="relié" />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <nav className="border-b border-line bg-surface lg:w-[280px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r" aria-label="Composants">
        <div className="border-b border-line px-4 py-3">
          {back}
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-bold text-ink">Composants</h1>
            <AddMenu busy={busy} groups={[[
              { label: "Composants React", hint: "Pour ce projet : plusieurs fichiers, ou un dossier", icon: <Code2 className="h-4 w-4" />, files: { accept: ".tsx,.jsx,.ts,.js,.mjs,.css,.json", multiple: true, folder: true, onFiles: (files) => void importReact(files) } },
              { label: "Écrire un composant React", hint: "En le décrivant, ou en code", icon: <Pencil className="h-4 w-4" />, onPick: () => pick({ type: "write", path: null }) },
            ], [
              { label: "Bibliothèque Figma", hint: "Ses variantes et ses états (.json, .zip)", icon: <Library className="h-4 w-4" />, files: { accept: ".json,.zip,application/json,application/zip", multiple: true, folder: true, onFiles: (files) => void importLibrary(files) } },
            ]]} />
          </div>
          {view.items.length + react.components.length > 0 && (
            <label className="relative mt-2 block">
              <span className="sr-only">Chercher un composant</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
              <input className="input-area h-9 py-0 pl-8 text-[13px]" placeholder="Chercher…" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
          )}
        </div>
        {used.length > 0 && (
          <section className="px-2 py-2">
            <h2 className={heading}>Dans vos écrans</h2>
            <ul>{used.map(figmaRow)}</ul>
          </section>
        )}
        {unused.length > 0 && (
          <details className="group px-2 py-2" open={Boolean(words) || !used.length || undefined}>
            <summary className={`${heading} min-h-[32px] cursor-pointer list-none rounded-lg hover:bg-surface-3 [&::-webkit-details-marker]:hidden`}>
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
              Pas encore utilisés · {unused.length}
            </summary>
            <ul>{unused.map(figmaRow)}</ul>
          </details>
        )}
        {(reacts.length > 0 || react.files.length > 0) && (
          <section className="px-2 py-2">
            <h2 className={heading}>
              Composants React
            </h2>
            <ul>
              {reacts.map((entry) => {
                const on = component?.id === entry.id;
                return (
                  <li key={entry.id}>
                    <button type="button" className={row(on)} aria-current={on ? "true" : undefined} onClick={() => pick({ type: "react", id: entry.id })}>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-medium ${on ? "text-accent-ink" : "text-ink"}`} title={entry.file}>{entry.name}</span>
                        <span className="block truncate text-[12px] text-ink-muted">{entry.shared ? "Design system · " : ""}{plural(propsOf(entry).length, "propriété", "propriétés")}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {react.files.length > 0 && !react.components.some((entry) => !entry.shared) && <p className="hint px-2">Aucun composant exporté dans ces fichiers : un composant s’écrit « export function Bouton(…) ».</p>}
            <div className="px-2"><MissingImports items={react.missing} /></div>
            {react.files.length > 0 && (
              <details className="px-2 pt-1 text-xs text-ink-subtle">
                <summary className="cursor-pointer">{plural(react.files.length, "fichier", "fichiers")}</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {react.files.map((file) => (
                    <li key={file.path} className="flex items-center gap-2">
                      <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" title={file.path} onClick={() => pick({ type: "write", path: file.path })}>{file.path}</button>
                      <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label={`Retirer ${file.path}`} disabled={busy} onClick={() => void changeReact(() => api.deleteReactFile(projectId, file.path)).then((done) => done && onRemoved(`« ${file.path} » retiré.`))}>
                        <Trash2 className="h-3 w-3" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}
        <div className="border-t border-line px-2 py-2">
          <button type="button" className={`${row(current?.type === "system")} text-sm font-medium ${current?.type === "system" ? "text-accent-ink" : "text-ink"}`} aria-current={current?.type === "system" ? "true" : undefined} onClick={() => pick({ type: "system" })}>
            <Palette className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
            Design system
          </button>
        </div>
      </nav>

      {item && shownSide === "look" ? (
        <ComponentSheet key={item.key} item={item} view={view} model={model} busy={busy} sides={sides} linkedTo={linkedTo?.name} onChange={async (update) => void (await changeLook(item.key, update))} onOpen={(key) => pick({ type: "figma", key })} />
      ) : (
        <main className="min-h-0 min-w-0 flex-1 bg-surface-2 lg:overflow-y-auto">
          {item && (
            <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-4">
              <h2 className="min-w-0 truncate text-lg font-bold text-ink">{item.name}</h2>
              {status && react.components.length > 0 && <span className={`chip ${status.tone}`}>{status.label}</span>}
              <span className="hint flex-1">{item.count ? plural(item.count, "utilisation dans les écrans", "utilisations dans les écrans") : "Pas encore utilisé dans les écrans"}</span>
              {sides}
            </header>
          )}
          <div className="mx-auto flex max-w-[960px] flex-col gap-5 p-4 sm:p-6">
            {current?.type === "system" ? (
              <DesignSystemSheet onChanged={() => void run(async () => {
                setView(await api.components(projectId));
                await refreshReact(await api.react(projectId));
              })} />
            ) : current?.type === "write" ? (
              <SourceEditor key={current.path ?? current.start?.path ?? "nouveau"} projectId={projectId} path={current.path} start={current.start} known={react.files.map((file) => file.path)} bundle={bundle} font={model.theme.font} busy={busy} llmReady={llmReady} onSettings={onSettings}
                onSave={async (path, source, link) => {
                  const { start } = current;
                  const loaded = await changeReact(async () => {
                    const saved = await api.addReactFiles(projectId, [await compileSource(path, source)]);
                    const own = saved.components.find((entry) => entry.file === path);
                    return link && start && own ? api.linkReact(projectId, start.key, { component: own.id, props: start.props }) : saved;
                  });
                  const made = loaded?.components.find((entry) => entry.file === path);
                  if (made) pick(link && start ? { type: "figma", key: start.key } : { type: "react", id: made.id });
                  const message = made ? `« ${made.name} » enregistré.` : "Fichier enregistré.";
                  // Linked, it is two changes: « Annuler » beside the message would only take back the link.
                  // Nor does it reach the design system, which is not in the history of the project.
                  if (loaded && ((link && start) || made?.shared)) toast("success", message);
                  else if (loaded) void onRemoved(message);
                }} />
            ) : figma && bundle ? (
              <LinkSheet key={figma.key + (react.links[figma.key]?.component ?? "")} item={figma} view={react} bundle={bundle} model={model} busy={busy}
                onConvert={async () => {
                  try {
                    const made = await api.convertToReact(projectId, figma.key);
                    pick({ type: "write", path: null, start: { ...made, key: figma.key, figma: figma.name } });
                  } catch (error) {
                    toast("error", (error as Error).message);
                  }
                }}
                onLink={(link) => {
                  setSide("react");
                  void changeReact(() => api.linkReact(projectId, figma.key, link));
                }}
                onUnlink={() => {
                  setSide("react");
                  void changeReact(() => api.unlinkReact(projectId, figma.key));
                }} />
            ) : component && bundle ? (
              <ReactComponentSheet key={component.id} component={component} bundle={bundle} model={model} busy={busy}
                onSource={() => pick({ type: "write", path: component.file })}
                onProps={(props) => changeReact(() => api.setReactProps(projectId, component.id, props))} />
            ) : (
              <div className="card flex flex-col items-start gap-3 p-6">
                <Component className="h-6 w-6 text-ink-subtle" aria-hidden />
                <h2 className="text-lg font-bold text-ink">Pas encore de composant</h2>
                <p className="max-w-[620px] text-sm leading-normal text-ink-muted">
                  Ceux de vos maquettes et de votre bibliothèque Figma apparaissent ici. Avec « Ajouter », importez aussi vos composants React, ou écrivez-en un : vous pourrez les poser sur vos écrans, et les relier à vos composants Figma.
                </p>
                <p className="hint max-w-[620px]">Le code React tourne dans un cadre isolé, sans accès au réseau ni à vos autres données.</p>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

/** L'apparence d'un composant Figma, état par état. */
function ComponentSheet({ item, view, model, busy, sides, linkedTo, onChange, onOpen }: {
  item: ComponentItem;
  view: ComponentsView;
  model: Model;
  busy: boolean;
  /** The « Apparence / React » switch. */
  sides: ReactNode;
  /** The React component drawn instead of the layers. */
  linkedTo?: string;
  onChange: (update: ComponentChange) => Promise<void>;
  onOpen: (key: string) => void;
}) {
  const toast = useToast();
  const [stateId, setStateId] = useState("rest");
  const [layer, setLayer] = useState("");
  const [styles, setStyles] = useState<Record<string, Styles>>(() => Object.fromEntries(item.states.map((row) => [row.id, row.style])));
  const [confirmReset, setConfirmReset] = useState(false);
  const [live, setLive] = useState(false);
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

  const shownProperties = PROPERTIES.filter((property) => (layerInfo?.type === "text" ? TEXT_PROPERTIES.includes(property.key) : !["color", "fontSize", "fontWeight"].includes(property.key)));
  const rare = (key: string) => !MAIN_PROPERTIES.includes(key);
  const properties = (list: typeof shownProperties) => (
    <div className="space-y-2.5">
      {list.map((property) => (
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
  );
  const toCheck = !item.reviewed && item.missing_states.length > 0;

  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface-2">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold text-ink">{item.name}</h2>
          <p className="hint">{item.used ? `Utilisé ${plural(item.count, "fois", "fois")} sur ${plural(item.screens.length, "écran", "écrans")}` : "Pas encore utilisé"}</p>
        </div>
        {sides}
      </header>

      <div className="mx-auto grid max-w-[1080px] gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {linkedTo && <p className="rounded-lg bg-surface-3 px-3 py-2 text-[13px] text-ink-muted">Le composant React « {linkedTo} » est dessiné à la place des calques. L’apparence réglée ici sert de secours, ou si vous retirez le lien.</p>}
          {toCheck && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
              <p className="min-w-0 flex-1">Sans aspect propre : {item.missing_states.join(", ")}.</p>
              <button type="button" className="font-medium underline" onClick={() => void onChange({ reviewed: true })}>C’est voulu</button>
            </div>
          )}
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-3">
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="États">
              {item.states.map((row) => (
                <button key={row.id} type="button" role="tab" aria-selected={row.id === state.id} onClick={() => setStateId(row.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium ${row.id === state.id ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${row.props || Object.keys(styles[row.id] ?? {}).length || row.id === "rest" ? "bg-success" : "bg-line-strong"}`} aria-hidden />
                  {row.name}
                  {row.custom && <span className="text-[11px] text-ink-subtle">({row.trigger === "hover" ? "survol" : "clic"})</span>}
                </button>
              ))}
              </div>
              <label className="ml-auto flex items-center gap-2 py-2 text-[13px] text-ink-muted" title="Survolez et cliquez le composant : ses états et son animation">
                <input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />
                Essayer
              </label>
            </div>
            <div className="flex min-h-[200px] items-center justify-center bg-[#FFFFFF] p-4"><div className="w-full"><ErrorBoundary fallback={<p className="p-4 text-center text-[13px] text-[#475467]">Aperçu indisponible pour ce composant.</p>}>
              {live ? <LivePreview item={item} model={model} setting={setting} /> : <StaticPreview item={item} model={model} setting={setting} state={state} />}
            </ErrorBoundary></div></div>
          </div>

          <div className="card p-4">
            <Fold plain title="Plus de réglages" note={differences.length ? `· ${plural(differences.length, "écart", "écarts")} avec Figma` : undefined}>
              <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-muted"><span className="chip">{LEVEL_LABEL[item.level]}</span></p>
              {(item.parts.length > 0 || item.inside.length > 0) && (
              <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-muted">
                {item.parts.length > 0 && <>Contient :{item.part_keys.map((key, index) => <button key={key} type="button" className="chip chip-accent" onClick={() => onOpen(key)}>{item.parts[index]}</button>)}</>}
                {item.inside.length > 0 && <span className="ml-2">Utilisé dans : {item.inside.join(", ")}</span>}
              </p>
            )}
              <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[13px] text-ink-muted">
            Type
            <select className="input-area h-9 min-h-0 w-auto py-0 text-[13px]" value={item.kind} onChange={(event) => void onChange({ kind: event.target.value })}>
              {kinds.map(([value, label]) => <option key={value} value={value}>{label}{item.kind_auto && value === item.kind ? " (détecté)" : ""}</option>)}
            </select>
          </label>
          <span className="text-[13px] text-ink-muted">Animation</span>
          <div className="inline-flex h-9 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Animation entre états">
            {ANIMATIONS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={item.animation === value} onClick={() => void onChange({ animation: value })}
                className={`rounded-lg px-3 text-[13px] font-medium ${item.animation === value ? "bg-surface text-ink shadow-sm" : "text-ink-muted"}`}>
                {label}
              </button>
            ))}
          </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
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
          <div className="border-t border-line pt-4">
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
                  <option value="none">Aucune variante (seulement « Apparence »)</option>
                </select>
                <p className="hint mt-2">
                  {state.id === "rest" ? "L’aspect de départ des instances." : state.custom ? `S’active ${state.trigger === "hover" ? "au survol" : "au clic, et se désactive au clic suivant"}.` : "Choisie une fois, elle s’applique à toutes les instances."}
                </p>
              </>
            ) : (
              <p className="hint mt-2">Importez la bibliothèque qui contient ce composant pour retrouver ses variantes. En attendant, réglez l’apparence de chaque état dans « Apparence ».</p>
            )}
            {state.custom && (
              <button type="button" className="btn-ghost btn-sm mt-2 text-danger-text" onClick={() => void onChange({ custom_states: item.custom_states.filter((entry) => entry.id !== state.id) })}>
                <X className="h-4 w-4" aria-hidden />
                Supprimer cet état
              </button>
            )}
          </div>

          <div className="border-t border-line pt-4">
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
            </Fold>
          </div>
        </div>

        <aside className="card flex h-fit flex-col gap-3 p-4" aria-label="Apparence">
          <div>
            <h3 className="text-sm font-bold text-ink">Apparence · {state.name}</h3>
            {state.id !== "rest" && <p className="hint mt-0.5">S’ajoute à l’apparence du repos.</p>}
          </div>
          {item.layers.length > 1 && (
          <label className="block text-[13px] font-medium text-ink">
            Calque
            <select className="input-area mt-1 text-[13px]" value={layer} onChange={(event) => setLayer(event.target.value)}>
              {item.layers.map((entry) => (
                <option key={entry.path} value={entry.path}>
                  {"  ".repeat(entry.depth)}{entry.path === "" ? `${item.name} (composant)` : entry.name}{entry.text ? ` — « ${entry.text} »` : ""}{Object.keys(styles[state.id]?.[entry.path] ?? {}).length ? " •" : ""}
                </option>
              ))}
            </select>
          </label>
          )}
          {properties(shownProperties.filter((property) => !rare(property.key)))}
          <Fold title="Autres réglages">{properties(shownProperties.filter((property) => rare(property.key)))}</Fold>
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
    </main>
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
