import { useState } from "react";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2, X } from "lucide-react";
import { SCENARIOS } from "../../player/TestShell";
import type { Device, Model, Scenario } from "../../player/types";
import type { TestTask, UserTest, VersionInfo } from "../../lib/types";
import { formatDateTime } from "../../lib/files";
import { BusyButton } from "../ui";

/** A change of the test, or how to make it from the test as it is by then. */
export type TestChange = Partial<UserTest> | ((test: UserTest) => Partial<UserTest>);

const newId = () => `t${Math.random().toString(36).slice(2, 12)}`;

/** Préparer : la version montrée aux participants, puis les tâches et leur chemin attendu. */
export function PreparePanel({ test, model, versions, changed, busy, onSave, onRefreeze }: {
  test: UserTest;
  /** The prototype is no longer the one of the frozen version. */
  changed: boolean;
  /** The frozen version of the test; null when it was deleted. */
  model: Model | null;
  versions: VersionInfo[];
  busy: boolean;
  onSave: (change: TestChange) => Promise<void>;
  onRefreeze: () => Promise<void>;
}) {
  const screens = model?.screens.map((screen) => ({ id: screen.id, name: screen.name })) ?? [];
  const setTask = (id: string, change: Partial<TestTask>) => onSave((now) => ({ tasks: now.tasks.map((task) => (task.id === id ? { ...task, ...change } : task)) }));
  const move = (index: number, by: number) => void onSave((now) => {
    const tasks = [...now.tasks];
    [tasks[index], tasks[index + by]] = [tasks[index + by], tasks[index]];
    return { tasks };
  });
  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Lock className="h-5 w-5 text-ink-subtle" aria-hidden />
          <h2 className="flex-1 text-[17px] font-bold text-ink">Ce que voit le participant</h2>
          {changed && <span className="chip chip-warning">Le prototype a changé depuis cette version</span>}
          <BusyButton className={changed ? "btn-soft btn-sm" : "btn-secondary btn-sm"} busy={busy} onClick={() => void onRefreeze()}>Reprendre le prototype actuel</BusyButton>
        </div>
        <p className="hint">Le test montre une version figée : vous pouvez continuer à modifier le prototype sans changer ce que voient les participants.</p>
        {!model && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning-text" role="alert">La version de ce test a été supprimée. Reprenez le prototype actuel, ou choisissez-en une autre.</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Version">
            <select className="input-area" value={model ? test.version_id : ""} onChange={(event) => void onSave({ version_id: event.target.value })}>
              {!versions.some((version) => version.id === test.version_id) && <option value={model ? test.version_id : ""}>{model ? test.version_label : "À choisir"}</option>}
              {versions.map((version) => <option key={version.id} value={version.id}>{version.label} · {formatDateTime(version.created_at)}</option>)}
            </select>
          </Field>
          {(model?.profiles?.length ?? 0) > 0 && (
            <Field label="Profil">
              <select className="input-area" value={test.profile ?? ""} onChange={(event) => void onSave({ profile: event.target.value || null })}>
                <option value="">Aucun</option>
                {model!.profiles!.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Situation">
            <select className="input-area" value={test.scenario} onChange={(event) => void onSave({ scenario: event.target.value as Scenario })}>
              {SCENARIOS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          {model?.screens.some((screen) => screen.alt) && (
            <Field label="Format">
              <select className="input-area" value={test.device} onChange={(event) => void onSave({ device: event.target.value as Device })}>
                <option value="auto">Selon la fenêtre</option>
                <option value="mobile">Mobile</option>
                <option value="desktop">Desktop</option>
              </select>
            </Field>
          )}
        </div>
      </section>

      {test.tasks.map((task, index) => (
        <section key={task.id} className="card flex flex-col gap-4 p-5" aria-label={`Tâche ${index + 1}`}>
          <div className="flex items-center gap-2">
            <span className="chip chip-accent shrink-0">Tâche {index + 1}</span>
            <Text className="input-area flex-1 font-medium" label="Titre de la tâche" value={task.title} onSave={(title) => setTask(task.id, { title })} />
            <button type="button" className="nn-icon-btn" disabled={index === 0} aria-label="Monter la tâche" onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
            <button type="button" className="nn-icon-btn" disabled={index === test.tasks.length - 1} aria-label="Descendre la tâche" onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
            <button type="button" className="nn-icon-btn hover:text-danger-text" disabled={test.tasks.length === 1} aria-label="Retirer la tâche" onClick={() => void onSave((now) => ({ tasks: now.tasks.filter((item) => item.id !== task.id) }))}><Trash2 className="h-4 w-4" aria-hidden /></button>
          </div>
          <Field label="Consigne lue par le participant">
            <Text multiline className="input-area min-h-[84px]" label="Consigne" value={task.instruction} placeholder="Une situation et un but, sans donner le nom des boutons. Par exemple : « Vous revenez d’un déplacement. Faites-vous rembourser le train. »"
              onSave={(instruction) => setTask(task.id, { instruction })} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Commence sur">
              <select className="input-area" value={task.start ?? ""} onChange={(event) => void setTask(task.id, { start: event.target.value || null })}>
                <option value="">Écran de départ du prototype</option>
                {screens.map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
              </select>
            </Field>
            <ScreenList label="Réussie si le participant arrive sur" empty="Aucun écran : c’est lui qui dit avoir terminé" add="Ajouter un écran d’arrivée" screens={screens} value={task.goals} onChange={(goals) => void setTask(task.id, { goals })} />
          </div>
          <ScreenList ordered label="Chemin attendu" empty="Aucun : les détours ne seront pas signalés" add="Ajouter une étape" screens={screens} value={task.path} onChange={(path) => void setTask(task.id, { path })} />
        </section>
      ))}
      <button type="button" className="btn-soft self-start" onClick={() => void onSave((now) => ({ tasks: [...now.tasks, { id: newId(), title: `Tâche ${now.tasks.length + 1}`, instruction: "", start: null, goals: [], path: [] }] }))}>
        <Plus className="h-4 w-4" aria-hidden />Ajouter une tâche
      </button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-ink-muted">{label}{children}</label>;
}

/** A text saved when the field is left. */
export function Text({ value, onSave, label, multiline, ...props }: { value: string; onSave: (value: string) => unknown; label: string; multiline?: boolean; className?: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const common = {
    ...props, "aria-label": label, value: draft ?? value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: async () => {
      if (draft !== null && draft !== value) await onSave(draft);
      setDraft(null);
    },
  };
  return multiline ? <textarea {...common} /> : <input {...common} />;
}

function ScreenList({ label, empty, add, screens, value, ordered, onChange }: {
  label: string; empty: string; add: string; screens: { id: string; name: string }[]; value: string[]; ordered?: boolean; onChange: (value: string[]) => void;
}) {
  const names = new Map(screens.map((screen) => [screen.id, screen.name]));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {!value.length && <span className="text-[13px] text-ink-subtle">{empty}</span>}
        {value.map((id, index) => (
          <span key={`${id}-${index}`} className={`chip ${names.has(id) ? "" : "chip-warning"}`}>
            {ordered && `${index + 1} · `}{names.get(id) ?? "Écran absent de cette version"}
            <button type="button" className="-my-1 -mr-1.5 flex h-6 w-6 items-center justify-center rounded-full hover:bg-surface-3" aria-label={`Retirer ${names.get(id) ?? "cet écran"}`} onClick={() => onChange(value.filter((_, i) => i !== index))}><X className="h-3.5 w-3.5" aria-hidden /></button>
          </span>
        ))}
        <select aria-label={add} className="input-area min-h-[32px] w-auto max-w-[220px] py-1 text-[13px]" value="" onChange={(event) => event.target.value && onChange([...value, event.target.value])}>
          <option value="">{add}</option>
          {screens.filter((screen) => ordered || !value.includes(screen.id)).map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
        </select>
      </div>
    </div>
  );
}
