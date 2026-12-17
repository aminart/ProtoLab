import { useMemo, useState } from "react";
import { Database, Info, RotateCcw, Sparkles } from "lucide-react";
import { api } from "../../lib/api";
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

function show(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "oui" : "non";
  return String(value);
}

/**
 * Mode direct : ce que ProtoLab a lu dans les calques Figma (champs, listes, données affichées) et le
 * jeu de données du prototype, que l'on garde tel que dans la maquette, génère avec l'IA ou importe.
 */
export function DataPanel({ project, model, llmReady, onChanged }: { project: ProjectOverview; model: Model; llmReady: boolean; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [count, setCount] = useState(12);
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
      lists: Object.entries(behaviors.lists ?? {}).map(([id, list]) => ({ id, list })),
      shown: Object.entries(behaviors.bindings ?? {}).filter(([, binding]) => !binding.aggregate),
      sends: Object.entries(behaviors.actions ?? {}).filter(([, action]) => action.type === "submit").map(([id, action]) => ({ id, label: textOf(screen.root, id), action })),
    };
  }).filter((item) => item.fields.length || item.lists.length || item.shown.length || item.sends.length), [model]);

  const names = new Map(model.screens.map((screen) => [screen.id, screen.name]));
  const entities: Entity[] = model.entities;

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-6 px-4 py-6 sm:px-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold text-ink">Données et saisie</h1>
          <p className="mt-1 max-w-[640px] text-sm leading-normal text-ink-muted">
            Ce que ProtoLab a lu dans vos calques Figma, et les données que montre le prototype. Tout se règle depuis Figma : renommez un calque et
            renvoyez l’écran avec le plugin.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-body">
          <input
            type="checkbox"
            checked={project.direct}
            disabled={busy !== null}
            onChange={(event) => void run("direct", () => api.setDirect(project.id, event.target.checked))}
          />
          Mode direct (champs et boutons lus dans Figma)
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
            Aucun objet de données pour l’instant. Dans Figma, nommez un conteneur <code>{"{{commandes[]}}"}</code> : ses enfants deviennent une liste, et
            leurs textes <code>{"{{montant}}"}</code> ses champs. Un texte <code>{"{{client.nom}}"}</code> affiche une donnée.
          </p>
        ) : (
          entities.map((entity) => {
            const records: DataRecord[] = model.seed[entity.name] ?? [];
            const origin = fromImport.has(entity.name) ? "généré ou importé" : "valeurs de la maquette";
            return (
              <div key={entity.name} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] font-bold text-ink">{entity.label}</h3>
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
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-2 text-xs text-ink-muted">
                      <tr>
                        {entity.fields.map((field) => (
                          <th key={field.name} className="px-3 py-2 font-medium">{field.label} <span className="font-normal text-ink-subtle">({field.type})</span></th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {records.slice(0, 8).map((record) => (
                        <tr key={record.id} className="border-t border-line">
                          {entity.fields.map((field) => <td key={field.name} className="px-3 py-1.5 text-ink-body">{show(record[field.name])}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {records.length > 8 && <p className="text-xs text-ink-subtle">… et {records.length - 8} autre(s).</p>}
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

      <section className="card flex flex-col gap-4 p-6">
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
              {lists.map(({ id, list }) => (
                <li key={id}>
                  Liste de <b className="font-medium">{list.entity}</b> ({Object.values(list.fields).join(", ")})
                  {list.target ? ` → un élément mène à « ${names.get(list.target) ?? list.target} »` : ""}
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
                  {action.target ? `, puis mène à « ${names.get(action.target) ?? action.target} »` : ""}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="flex gap-3 rounded-[10px] border border-line bg-surface px-5 py-4 text-[13px] leading-relaxed text-ink-muted">
        <Info className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden />
        <div className="flex flex-col gap-1">
          <p><b className="font-medium text-ink-body">Conventions de nommage des calques dans Figma</b></p>
          <p><code>{"{{commandes[]}}"}</code> sur un conteneur : liste répétée pour chaque élément ; le premier enfant est le modèle.</p>
          <p><code>{"{{montant}}"}</code> sur un texte d’un élément de liste : un champ de l’élément.</p>
          <p><code>{"{{client.nom}}"}</code> sur un texte : affiche la donnée. <code>{"{{nom}}"}</code> : reprend ce qui a été saisi dans le champ « nom ».</p>
          <p>Champs : le libellé donne le nom et la règle. « E-mail * » est un e-mail obligatoire ; « Montant », un nombre ; « Date de naissance », une date.</p>
          <p>Un bouton « Valider », « Envoyer », « Se connecter »… vérifie les champs avant de suivre son lien Figma.</p>
        </div>
      </section>
    </div>
  );
}
