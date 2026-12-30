/**
 * Le petit moteur du prototype : l'écran affiché, l'historique, les données fictives et la saisie.
 * Pour en faire une vraie application, remplacez-le par votre routeur et vos appels de service :
 * les écrans n'utilisent que `useApp` et `useForm`.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentType, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { branchTarget, cloneSeed, coerce, compare, formatValue, validate } from "./engine";
import { afterPress } from "./press";
import type { Branch, DataRecord, Entity, FieldRule, Operator, Overlay } from "./types";

export type { DataRecord, Entity, FieldRule, Overlay } from "./types";

type Values = Record<string, string | boolean>;
type Where = { field: string; op: Operator; value: unknown };

interface State {
  screen: string;
  history: string[];
  /** Écran ouvert par-dessus (fenêtre, menu, message). */
  overlay: string | null;
  data: Record<string, DataRecord[]>;
  /** Élément choisi, par donnée. */
  current: Record<string, string>;
  forms: Record<string, Values>;
  errors: Record<string, Record<string, string>>;
  /** Dernière saisie, par nom de champ : un autre écran peut la reprendre. */
  typed: Record<string, string>;
  variables: Record<string, unknown>;
  /** Variante montrée d'un composant (onglet, accordéon), par écran. */
  variants: Record<string, string>;
}

interface Setup {
  screens: Record<string, ComponentType>;
  overlays: Record<string, Overlay>;
  start: string;
  data: Record<string, DataRecord[]>;
  entities: Entity[];
  variables: Record<string, unknown>;
}

const plain = (text: unknown) => String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function createApp(setup: Setup, state: State, change: (update: (state: State) => State) => void) {
  const entity = (name: string) => setup.entities.find((item) => item.name === name);
  const records = (name: string) => state.data[name] ?? [];
  const record = (name: string) => records(name).find((item) => item.id === state.current[name]) ?? records(name)[0];

  /** Ouvre un écran ; ceux de `overlays` s'ouvrent par-dessus. */
  const go = (screen: string | null | undefined) => {
    if (!screen || !setup.screens[screen]) return;
    if (setup.overlays[screen]) return open(screen);
    change((now) => (now.screen === screen ? { ...now, overlay: null } : { ...now, screen, overlay: null, history: [...now.history, now.screen] }));
  };
  const open = (screen: string) => change((now) => ({ ...now, overlay: screen }));
  const close = () => change((now) => ({ ...now, overlay: null }));
  /** Remplace la fenêtre ouverte, ou l'écran sans l'ajouter à l'historique. */
  const swap = (screen: string) => change((now) => (now.overlay ? { ...now, overlay: screen } : { ...now, screen }));
  const back = () => change((now) => {
    if (now.overlay) return { ...now, overlay: null };
    if (!now.history.length) return now;
    return { ...now, screen: now.history[now.history.length - 1], history: now.history.slice(0, -1) };
  });

  return {
    state, change, go, open, close, swap, back, records, record,
    /** L'élément sur lequel portent les écrans suivants (celui de la carte cliquée). */
    choose: (name: string, id: string) => change((now) => ({ ...now, current: { ...now.current, [name]: id } })),
    /** Un champ d'une donnée, mis en forme ; `item` : la ligne d'une liste, sinon l'élément choisi. */
    show: (name: string, field: string, fallback = "", item: DataRecord | undefined = record(name)) => (item ? formatValue(item[field], entity(name), field) : fallback),
    /** Dans un écran de détail : la valeur de l'élément choisi, ou le texte de la maquette avant tout choix. */
    chosen: (name: string, field: string, drawn: string, part?: string) => {
      const item = records(name).find((one) => one.id === state.current[name]);
      if (!item) return drawn;
      const value = formatValue(item[field], entity(name), field);
      return part && drawn.includes(part) ? drawn.replace(part, () => value) : value;
    },
    count: (name: string, where?: Where) => records(name).filter((item) => !where || compare(item[where.field], where.op, where.value)).length.toLocaleString("fr-FR"),
    total: (name: string, field: string, where?: Where) =>
      formatValue(records(name).filter((item) => !where || compare(item[where.field], where.op, where.value)).reduce((sum, item) => sum + (Number(item[field]) || 0), 0), entity(name), field),
    /** Ce qui a été saisi dans un champ ; `part` : la partie du texte que la saisie remplace. */
    typed: (field: string, fallback: string, part?: string) => {
      const value = state.typed[field]?.trim() ? state.typed[field] : null;
      return value === null ? fallback : part && fallback.includes(part) ? fallback.replace(part, () => value) : value;
    },
    test: (value: unknown, op: Operator, wanted: unknown) => compare(value, op, wanted),
    variable: (name: string) => state.variables[name],
    setVariable: (name: string, value: (before: unknown) => unknown) => change((now) => ({ ...now, variables: { ...now.variables, [name]: value(now.variables[name]) } })),
    /** Change un élément (l'élément choisi, ou `id`), puis ouvre un écran. */
    update: (name: string, values: Record<string, unknown>, then?: string | null, options: { id?: string; branches?: Branch[] } = {}) => {
      const id = options.id ?? record(name)?.id;
      change((now) => ({ ...now, data: { ...now.data, [name]: (now.data[name] ?? []).map((item) => (item.id === id ? { ...item, ...values } : item)) } }));
      go(branchTarget({ ...records(name).find((item) => item.id === id), ...values }, options.branches) ?? then);
    },
    remove: (name: string, then?: string | null, row?: string) => {
      const id = row ?? record(name)?.id;
      change((now) => ({ ...now, data: { ...now.data, [name]: (now.data[name] ?? []).filter((item) => item.id !== id) }, current: { ...now.current, [name]: "" } }));
      if (then) go(then);
      // Une ligne retirée d'une liste : on reste sur la liste.
      else if (row === undefined) back();
    },
  };
}

export type App = ReturnType<typeof createApp>;

const Context = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(Context);
  if (!app) throw new Error("useApp s'utilise dans <Prototype>.");
  return app;
}

/** Les champs, cases, filtres et onglets d'un écran. */
export function useForm(screen: string, rules: Record<string, FieldRule> = {}) {
  const app = useApp();
  const { state, change } = app;
  const values = state.forms[screen] ?? {};
  const errors = state.errors[screen] ?? {};
  const value = (id: string): string => {
    if (values[id] !== undefined) return String(values[id]);
    const name = rules[id]?.field;
    return name ? state.typed[name] ?? "" : "";
  };
  const put = (id: string, next: string | boolean) => change((now) => {
    const name = rules[id]?.field;
    const { [id]: _, ...others } = now.errors[screen] ?? {};
    return {
      ...now,
      forms: { ...now.forms, [screen]: { ...now.forms[screen], [id]: next } },
      errors: { ...now.errors, [screen]: others },
      typed: name && typeof next === "string" ? { ...now.typed, [name]: next } : now.typed,
    };
  });
  const check = () => Object.fromEntries(Object.entries(rules).map(([id, rule]) => [id, validate(value(id), rule)]).filter(([, message]) => message)) as Record<string, string>;
  type Change = ChangeEvent<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>;
  const listen = (id: string) => ({
    onChange: (event: { target: EventTarget }) => put(id, (event.target as HTMLInputElement).value ?? ""),
    // Après le clic qui fait quitter le champ : le message décale l'écran, et le clic serait perdu.
    onBlur: () => afterPress(() => change((now) => {
      const name = rules[id]?.field;
      const typed = String(now.forms[screen]?.[id] ?? (name ? now.typed[name] : "") ?? "");
      const message = typed.trim() ? validate(typed, rules[id]) : null;
      if (!message || (now.screen !== screen && now.overlay !== screen)) return now;
      return { ...now, errors: { ...now.errors, [screen]: { ...now.errors[screen], [id]: message } } };
    })),
  });

  return {
    /** À étaler sur un <input>, <textarea> ou <select>. */
    field: (id: string) => ({ value: value(id), "aria-invalid": Boolean(errors[id]), ...listen(id) } as { value: string; "aria-invalid": boolean; onChange: (event: Change) => void; onBlur: () => void }),
    /** À étaler autour d'un de vos composants de saisie : la frappe remonte jusqu'ici. */
    listen,
    error: (id: string): string | undefined => errors[id],
    get invalid() { return Object.keys(check()).length > 0; },
    checked: (id: string) => Boolean(values[id]),
    toggle: (id: string) => put(id, !values[id]),
    text: (id: string) => (values[id] === undefined ? "" : String(values[id])),
    /** Ouvre le choix d'un fichier et retient son nom. */
    pickFile: (id: string) => {
      const input = document.createElement("input");
      input.type = "file";
      input.onchange = () => { const name = input.files?.[0]?.name; if (name) put(id, name); };
      input.click();
    },
    /** Variante montrée d'un composant ; "" : celle de la maquette. */
    variant: (id: string) => state.variants[`${screen}/${id}`] ?? "",
    setVariants: (next: Record<string, string>) => change((now) => ({ ...now, variants: { ...now.variants, ...Object.fromEntries(Object.entries(next).map(([id, name]) => [`${screen}/${id}`, name])) } })),
    /** Les lignes d'une liste : recherche, filtres allumés, tri. */
    list: (name: string, options: { search?: string; filters?: (Where & { by: string })[]; sort?: { field: string; order: "asc" | "desc" } } = {}) => {
      let found = app.records(name);
      const query = options.search ? plain(value(options.search)).trim() : "";
      if (query) found = found.filter((item) => Object.entries(item).some(([key, one]) => key !== "id" && plain(one).includes(query)));
      for (const filter of options.filters ?? []) if (values[filter.by]) found = found.filter((item) => compare(item[filter.field], filter.op, filter.value));
      const sort = options.sort;
      if (sort) {
        const order = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? a - b : String(a ?? "").localeCompare(String(b ?? ""), "fr", { numeric: true }));
        found = [...found].sort((a, b) => order(a[sort.field], b[sort.field]) * (sort.order === "desc" ? -1 : 1));
      }
      return found;
    },
    /** Vérifie les champs, crée la donnée saisie, puis ouvre l'écran suivant. */
    submit: ({ create, set, branches, then }: { create?: string; set?: Record<string, unknown>; branches?: Branch[]; then?: string | null }) => {
      const wrong = check();
      if (Object.keys(wrong).length) return change((now) => ({ ...now, errors: { ...now.errors, [screen]: wrong } }));
      const made: DataRecord = { id: `${create ?? "envoi"}_${Date.now().toString(36)}` };
      if (create) {
        for (const [id, rule] of Object.entries(rules)) if (rule.entity === create && rule.field) made[rule.field] = coerce(value(id), rule);
        Object.assign(made, set);
      }
      change((now) => ({
        ...now,
        ...(create ? { data: { ...now.data, [create]: [made, ...(now.data[create] ?? [])] }, current: { ...now.current, [create]: made.id } } : {}),
        forms: { ...now.forms, [screen]: {} },
        errors: { ...now.errors, [screen]: {} },
      }));
      app.go((create ? branchTarget(made, branches) : null) ?? then);
    },
  };
}

/** Une action après un délai, une fois l'écran affiché. */
export function useAfter(delay: number, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const timer = window.setTimeout(() => latest.current(), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);
}

/** Dans un composant qui contient plusieurs boutons : l'action de celui dont le texte est cliqué. */
export function clickOn(event: MouseEvent, actions: Record<string, () => void>, otherwise?: () => void) {
  const label = plain((event.target as HTMLElement).closest("button, a, [role=button]")?.textContent).replace(/[^a-z0-9]/g, "");
  const found = Object.entries(actions).find(([name]) => label && plain(name).replace(/[^a-z0-9]/g, "") === label);
  (found?.[1] ?? otherwise)?.();
}

/** Entrée et Espace valent un clic, pour ce qui n'est pas un vrai bouton. */
export const pressable = {
  role: "button",
  tabIndex: 0,
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    event.currentTarget.click();
  },
};

/** L'élément de la maquette auquel une ligne ressemble le plus : il donne sa photo, son icône, son badge. */
export function lookOf(item: DataRecord, examples: Record<string, unknown>[], count: number): number {
  const scores = examples.map((example) => Object.entries(example).filter(([key, value]) => String(item[key] ?? "") === String(value ?? "")).length);
  const best = Math.max(0, ...scores);
  let hash = 0;
  for (const char of item.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Math.min(best ? scores.indexOf(best) : examples.length ? hash % examples.length : 0, count - 1);
}

export function Checkmark() {
  return (
    <svg className="proto-check" viewBox="0 0 24 24" aria-hidden>
      <rect x="1" y="1" width="22" height="22" rx="5" />
      <path d="M6 12.5l4 4 8-9" />
    </svg>
  );
}

/** Affiche l'écran courant, et celui ouvert par-dessus. */
export function Prototype(setup: Setup): ReactNode {
  const [state, change] = useState<State>(() => {
    const wanted = decodeURIComponent(window.location.hash.slice(2));
    return {
      screen: setup.screens[wanted] ? wanted : setup.start, history: [], overlay: null, data: cloneSeed(setup.data),
      current: {}, forms: {}, errors: {}, typed: {}, variables: setup.variables, variants: {},
    };
  });
  const app = useMemo(() => createApp(setup, state, change), [setup, state]);
  const Screen = setup.screens[state.screen];
  const Over = state.overlay ? setup.screens[state.overlay] : null;
  const overlay = state.overlay ? setup.overlays[state.overlay] : undefined;

  // L'adresse suit l'écran : recharger la page y revient.
  useEffect(() => {
    window.history.replaceState(null, "", `#/${encodeURIComponent(state.screen)}`);
    window.scrollTo(0, 0);
  }, [state.screen]);
  useEffect(() => {
    if (!overlay?.autoClose) return;
    const timer = window.setTimeout(() => app.close(), overlay.autoClose);
    return () => window.clearTimeout(timer);
  }, [state.overlay]);
  useEffect(() => {
    if (!state.overlay) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") app.close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.overlay]);

  const place: CSSProperties = { alignItems: overlay?.align ?? "center", justifyContent: overlay?.justify ?? "center", background: overlay?.background ?? "rgba(16, 24, 40, 0.45)" };
  return (
    <Context.Provider value={app}>
      <main className="proto-page"><Screen key={state.screen} /></main>
      {Over && (
        <div className="proto-overlay" style={place} onClick={overlay?.closeOutside === false ? undefined : () => app.close()}>
          <div className="proto-window" role="dialog" aria-modal onClick={(event) => event.stopPropagation()}><Over key={state.overlay} /></div>
        </div>
      )}
    </Context.Provider>
  );
}
