import { useEffect, useMemo, useRef, useState } from "react";
import { Database, Info, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview } from "../../lib/types";
import type { DataRecord, Entity, Model, PNode } from "../../player/types";
import { useToast } from "../Toasts";
import { BusyButton, FileDrop } from "../ui";

const FORMATS: Record<string, string> = {
  text: "texte",
  long_text: "texte long",
  number: "nombre",
  date: "date",
  email: "e-mail",
  phone: "téléphone",
  select: "liste de choix",
};

function textOf(root: PNode | null | undefined, id: string): string {
  const stack = root ? [root] : [];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.id === id) {
      const texts: string[] = [];
      const inner = [node];
      while (inner.length) {
        const item = inner.pop()!;
        if (item.type === "text" && item.text) texts.push(item.text);
        inner.push(...(item.children ?? []));
      }
      return node.input?.label || texts.reverse().join(" ").trim() || node.name;
    }
    stack.push(...(node.children ?? []));
  }
  return id;
}

/** A name you can change in place: saved when you leave the field. */
function Rename({ value, label, onCommit, className = "", empty = false }: { value: string; label: string; onCommit: (value: string) => void; className?: string; /** May be left empty: the cell of a table. */ empty?: boolean }) {
  return (
    <input
      key={value}
      defaultValue={value}
      aria-label={label}
      title={empty ? undefined : "Cliquez pour renommer"}
      className={`min-w-0 rounded border border-transparent bg-transparent px-1 hover:border-line-strong focus:border-accent focus:bg-surface focus:outline-none ${className}`}
      onBlur={(event) => {
        const next = event.target.value.trim();
        if ((next || empty) && next !== value) onCommit(next);
      }}
      onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
    />
  );
}

function show(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "oui" : "non";
  return String(value);
}

const SHOWN = 8;

/** The records of an object, changed in place: a cell when one leaves it, a row added or removed at once. */
function RecordsTable({ entity, records: saved, busy, onRename, onWrite }: { entity: Entity; records: DataRecord[]; busy: boolean; onRename: (field: string, label: string) => void; onWrite: (records: Record<string, unknown>[]) => Promise<unknown> }) {
  // What is typed quickly from cell to cell is saved in order, each time with what came before.
  const [records, setRecords] = useState(saved);
  const latest = useRef(saved);
  const waiting = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (waiting.current) return;
    latest.current = saved;
    setRecords(saved);
  }, [saved]);
  const write = (change: (records: DataRecord[]) => DataRecord[]) => {
    const next = change(latest.current);
    latest.current = next;
    setRecords(next);
    waiting.current += 1;
    queue.current = queue.current.then(() => {
      waiting.current -= 1;
      return onWrite(next);
    });
  };
  const [all, setAll] = useState(false);
  const shown = all ? records : records.slice(0, SHOWN);
  const add = () => {
    // Filled like the last one: it shows at once in the mockup, one changes what differs.
    const first = entity.fields.find((field) => field.type === "text" || field.type === "long_text");
    setAll(true);
    write((rows) => [...rows, { ...rows[rows.length - 1], ...(first ? { [first.name]: "Nouveau" } : {}), id: `${entity.name}_n${Date.now().toString(36)}` }]);
  };
  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-2 text-xs text-ink-muted">
            <tr>
              {entity.fields.map((field) => (
                <th key={field.name} className="px-1 py-1.5 font-medium">
                  <Rename value={field.label} label={`Nom de la colonne ${field.label}`} className="w-full font-medium text-ink-body" onCommit={(label) => onRename(field.name, label)} />
                </th>
              ))}
              <th className="w-10"><span className="sr-only">Supprimer</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((record, index) => (
              <tr key={record.id} className="border-t border-line">
                {entity.fields.map((field) => (
                  <td key={field.name} className="min-w-[120px] px-1 py-1">
                    <Rename value={record[field.name] === null || record[field.name] === undefined ? "" : show(record[field.name])} label={`${field.label}, ligne ${index + 1}`} empty className="w-full py-0.5 text-ink-body"
                      onCommit={(value) => write((rows) => rows.map((item) => (item.id === record.id ? { ...item, [field.name]: value } : item)))} />
                  </td>
                ))}
                <td className="px-1 text-right">
                  <button type="button" className="nn-icon-btn h-8 w-8 disabled:opacity-40" disabled={busy || records.length < 2} aria-label={`Supprimer la ligne ${index + 1}`} title="Supprimer la ligne"
                    onClick={() => write((rows) => rows.filter((item) => item.id !== record.id))}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-4">
        <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-ink disabled:opacity-40" disabled={busy} onClick={add}>
          <Plus className="h-4 w-4" aria-hidden /> Ajouter une ligne
        </button>
        {!all && records.length > SHOWN && (
          <button type="button" className="text-sm text-ink-muted hover:text-ink" onClick={() => setAll(true)}>Voir {plural(records.length - SHOWN, "autre ligne", "autres lignes")}</button>
        )}
      </div>
    </>
  );
}

/** Scrolls the page of the data alone: the bar of the app stays where it is. */
function bring(part: HTMLElement, above: number): void {
  const page = part.closest("main");
  if (page) page.scrollTop += part.getBoundingClientRect().top - page.getBoundingClientRect().top - above;
}

const anchor = (entity: string) => `donnees-${entity || "figma"}`;

/** The lists of the page, to go to one; the one being read is marked. */
function Contents({ entities, seed }: { entities: Entity[]; seed: Model["seed"] }) {
  const [current, setCurrent] = useState<string | null>(null);
  const names = entities.map((entity) => entity.name).join("|");
  useEffect(() => {
    const parts = [...names.split("|"), ""].flatMap((name) => document.getElementById(anchor(name)) ?? []);
    const seen = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) seen.add(entry.target); else seen.delete(entry.target);
      const first = parts.find((part) => seen.has(part));
      if (first) setCurrent(first.id);
    }, { rootMargin: "-80px 0px -40% 0px" });
    parts.forEach((part) => observer.observe(part));
    return () => observer.disconnect();
  }, [names]);
  const go = (id: string) => {
    const part = document.getElementById(id);
    if (part) bring(part, 16);
    part?.focus({ preventScroll: true });
    setCurrent(id);
  };
  const entry = (name: string, label: string, count?: number) => (
    <li key={name}>
      <button type="button" aria-current={current === anchor(name) || undefined} onClick={() => go(anchor(name))}
        className={`flex min-h-[32px] w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] ${current === anchor(name) ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-body hover:bg-surface-3"}`}>
        <span className="min-w-0 flex-1">{label}</span>
        {count !== undefined && <span className="shrink-0 text-xs text-ink-subtle">{count}</span>}
      </button>
    </li>
  );
  return (
    <nav aria-label="Sommaire des données" className="sticky top-4 hidden max-h-[calc(100vh-110px)] w-[210px] shrink-0 overflow-y-auto lg:block">
      <ul className="flex flex-col gap-0.5">
        {entities.map((entity) => entry(entity.name, entity.label, (seed[entity.name] ?? []).length))}
        <li aria-hidden className="my-1 border-t border-line" />
        {entry("", "Lu dans Figma")}
      </ul>
    </nav>
  );
}

/**
 * Ce que ProtoLab a lu dans les calques Figma (champs, listes, données affichées) et le
 * jeu de données du prototype, que l'on garde tel que dans la maquette, génère avec l'IA ou importe.
 */
export function DataPanel({ project, model, llmReady, focus = null, onChanged }: { project: ProjectOverview; model: Model; llmReady: boolean; /** The list to show first. */ focus?: string | null; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [count, setCount] = useState(12);
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown.current) bring(shown.current, 80);
  }, []);
  const fromImport = new Set((project.analysis?.entities ?? []).map((item) => item.name));

  const run = async (key: string, task: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await task();
      await onChanged();
      if (done) toast("success", done);
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const read = useMemo(() => model.screens.filter((screen) => screen.root).map((screen) => {
    const behaviors = screen.behaviors;
    return {
      screen,
      fields: Object.entries(behaviors.fields ?? {}).map(([id, rule]) => ({ id, label: textOf(screen.root, id), rule })),
      lists: [
        ...Object.entries(behaviors.lists ?? {}).map(([id, list]) => ({ id, entity: list.entity, fields: Object.values(list.fields), target: list.target })),
        ...Object.entries(behaviors.tables ?? {}).map(([id, table]) => ({ id, entity: table.entity, fields: Object.keys(table.rows[0]?.values ?? {}), target: null })),
      ],
      shown: Object.entries(behaviors.bindings ?? {}).filter(([, binding]) => !binding.aggregate),
      sends: Object.entries(behaviors.actions ?? {}).filter(([, action]) => action.type === "submit").map(([id, action]) => ({ id, label: textOf(screen.root, id), action })),
    };
  }).filter((item) => item.fields.length || item.lists.length || item.shown.length || item.sends.length), [model]);

  const names = new Map(model.screens.map((screen) => [screen.id, screen.name]));
  const entities: Entity[] = model.entities;
  const labels = new Map(entities.map((entity) => [entity.name, entity]));

  return (
    <div className={`mx-auto flex w-full items-start ${entities.length > 3 ? "max-w-[1220px]" : "max-w-[980px]"} gap-8 px-4 py-6 sm:px-7`}>
    {entities.length > 3 && <Contents entities={entities} seed={model.seed} />}
    <div className="flex min-w-0 max-w-[980px] flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold text-ink">Données</h1>
          <p className="mt-1 max-w-[640px] text-sm leading-normal text-ink-muted">
            Rien à préparer dans Figma : ProtoLab repère seul les champs, les boutons qui valident et les listes. Modifiez ici les données,
            et réglez le reste en cliquant sur un élément de l’écran.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-body">
          <input
            type="checkbox"
            checked={project.direct}
            disabled={busy !== null}
            onChange={(event) => void run("direct", () => api.setDirect(project.id, event.target.checked))}
          />
          Lire les champs, les boutons et les listes dans Figma
        </label>
      </div>

      <section className="card flex flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[17px] font-bold text-ink">
            <Database className="h-5 w-5 text-accent" aria-hidden /> Jeu de données
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Éléments par liste
              <select className="rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm" value={count} onChange={(event) => setCount(Number(event.target.value))}>
                {[6, 12, 20, 30].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <BusyButton
              busy={busy === "generate"}
              disabled={!llmReady || !entities.length}
              title={llmReady ? undefined : "Configurez le modèle IA dans Paramètres"}
              onClick={() => void run("generate", () => api.generateData(project.id, count), "Données générées.")}
            >
              <Sparkles className="h-4 w-4" aria-hidden /> Générer avec l’IA
            </BusyButton>
          </div>
        </div>
        {!entities.length ? (
          <p className="text-sm leading-normal text-ink-muted">
            Aucune liste repérée pour l’instant. ProtoLab reconnaît une liste quand des éléments semblables se répètent et diffèrent par
            leurs textes. Vous pouvez aussi importer un tableau ci-dessous.
          </p>
        ) : (
          entities.map((entity) => {
            const records: DataRecord[] = model.seed[entity.name] ?? [];
            const origin = fromImport.has(entity.name) ? "modifié, généré ou importé" : "valeurs de la maquette";
            return (
              <div key={entity.name} id={anchor(entity.name)} tabIndex={-1} ref={entity.name === focus ? shown : undefined} className={`flex scroll-mt-4 outline-none flex-col gap-2 ${entity.name === focus ? "-m-2 rounded-lg p-2 ring-2 ring-accent" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Rename
                    value={entity.label}
                    label={`Nom de l’objet ${entity.label}`}
                    className="text-[15px] font-bold text-ink"
                    onCommit={(label) => void run(`label:${entity.name}`, () => api.renameData(project.id, entity.name, { label }))}
                  />
                  <span className="rounded-full bg-surface-3 px-2 py-0.5 text-xs text-ink-muted">{records.length} élément{records.length > 1 ? "s" : ""} · {origin}</span>
                  {fromImport.has(entity.name) && (
                    <button
                      type="button"
                      className="ml-auto flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-ink"
                      disabled={busy !== null}
                      onClick={() => void run(`reset:${entity.name}`, () => api.deleteData(project.id, entity.name), "Valeurs de la maquette rétablies.")}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden /> Revenir aux valeurs de la maquette
                    </button>
                  )}
                </div>
                <RecordsTable
                  entity={entity}
                  records={records}
                  busy={busy !== null}
                  onRename={(field, label) => void run(`label:${entity.name}`, () => api.renameData(project.id, entity.name, { fields: { [field]: label } }))}
                  onWrite={(next) => run(`write:${entity.name}`, () => api.writeData(project.id, entity.name, next))}
                />
              </div>
            );
          })
        )}
        <FileDrop
          compact
          accept=".csv,.json,text/csv,application/json"
          multiple
          label="Ou importez vos propres données (.csv ou .json, un fichier par objet, nommé comme lui)"
          busy={busy === "upload"}
          onFiles={(files) => void run("upload", () => api.uploadData(project.id, files), "Données importées.")}
        />
      </section>

      <section id={anchor("")} tabIndex={-1} className="card flex scroll-mt-4 flex-col gap-4 p-6 outline-none">
        <h2 className="text-[17px] font-bold text-ink">Lu dans Figma, écran par écran</h2>
        {!read.length && <p className="text-sm text-ink-muted">Rien pour l’instant : ni champ, ni liste, ni donnée affichée.</p>}
        {read.map(({ screen, fields, lists, shown, sends }) => (
          <div key={screen.id} className="flex flex-col gap-1.5 border-t border-line pt-3 first:border-t-0 first:pt-0">
            <h3 className="text-[15px] font-bold text-ink">{screen.name}</h3>
            <ul className="flex flex-col gap-1 text-sm text-ink-body">
              {fields.map(({ id, label, rule }) => (
                <li key={id}>
                  Champ <b className="font-medium">{label}</b> → retenu sous « {rule.field} », {FORMATS[rule.format] ?? rule.format}
                  {rule.required ? ", obligatoire" : ""}
                </li>
              ))}
              {lists.map(({ id, ...list }) => (
                <li key={id}>
                  Liste de <b className="font-medium">{labels.get(list.entity)?.label ?? list.entity}</b> ({list.fields.map((name) => labels.get(list.entity)?.fields.find((field) => field.name === name)?.label ?? name).join(", ")})
                  {list.target ? ` → un élément relié à « ${names.get(list.target) ?? list.target} »` : ""}
                </li>
              ))}
              {shown.map(([id, binding]) => (
                <li key={id}>
                  Texte {binding.entity === "saisie" ? <>reprenant la saisie « {binding.field} »</> : <>affichant {binding.entity}.{binding.field}</>}
                </li>
              ))}
              {sends.map(({ id, label, action }) => (
                <li key={id}>
                  Bouton <b className="font-medium">{label}</b> : vérifie les champs
                  {action.entity ? `, ajoute un élément à « ${action.entity} »` : ""}
                  {action.target ? `, puis va à « ${names.get(action.target) ?? action.target} »` : ""}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="flex gap-3 rounded-[10px] border border-line bg-surface px-5 py-4 text-[13px] leading-relaxed text-ink-muted">
        <Info className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden />
        <div className="flex flex-col gap-1">
          <p><b className="font-medium text-ink-body">Régler dans ProtoLab, sans toucher à Figma</b></p>
          <p>Réafficher une saisie (« Bonjour Marie ») : cliquez sur le texte dans l’écran, Plus de réglages › Affiche › Ce qui a été saisi dans le champ…</p>
          <p>Un champ : cliquez dessus pour le rendre obligatoire, changer son format ou son message d’erreur.</p>
          <p>Une liste : cliquez dessus pour choisir l’élément qui s’ouvre au clic, le tri ou un champ de recherche.</p>
          <p>Renommez ci-dessus un objet ou une colonne (« Texte 1 » → « Article ») : cliquez sur son nom.</p>
        </div>
      </section>
    </div>
    </div>
  );
}
