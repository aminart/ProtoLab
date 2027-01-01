import { Download, Plus, Trash2, X } from "lucide-react";
import { SCENARIOS } from "../../player/TestShell";
import type { Device, Model, Scenario } from "../../player/types";
import type { TestTask, UserTest } from "../../lib/types";
import { Fold } from "../editor/Palette";
import { BusyButton } from "../ui";
import { Text } from "./common";

/** A change of the test, or how to make it from the test as it is by then. */
export type TestChange = Partial<UserTest> | ((test: UserTest) => Partial<UserTest>);

const newId = () => `t${Math.random().toString(36).slice(2, 12)}`;

/** Ce que doit faire le participant, et le fichier à lui envoyer ; le reste est replié. */
export function TaskCard({ test, model, profiles, busy, onSave, onDownload, onPreview, children }: {
  test: UserTest;
  /** The frozen version of the test; null when it was deleted. */
  model: Model | null;
  /** Those of the prototype as it is now: a test is brought up to date when it is sent. */
  profiles: { id: string; name: string }[];
  busy: string | null;
  onSave: (change: TestChange) => Promise<void>;
  onDownload: () => void;
  onPreview: () => void;
  /** More rare settings. */
  children?: React.ReactNode;
}) {
  const screens = model?.screens.map((screen) => ({ id: screen.id, name: screen.name })) ?? [];
  const several = test.tasks.length > 1;
  const setTask = (id: string, change: Partial<TestTask>) => onSave((now) => ({ tasks: now.tasks.map((task) => (task.id === id ? { ...task, ...change } : task)) }));
  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6">
      <h2 className="text-base font-bold text-ink">Que doit faire le participant ?</h2>
      {test.tasks.map((task, index) => (
        <div key={task.id} className="flex items-start gap-2">
          {several && <span className="w-5 pt-2.5 text-sm text-ink-subtle">{index + 1}.</span>}
          <Text multiline id={`task-${task.id}`} className={`input-area text-[15px] leading-normal ${several ? "min-h-[64px]" : "min-h-[84px]"}`} label={several ? `Consigne ${index + 1}` : "Consigne"} value={task.instruction}
            placeholder="Ex. : Vous revenez d’un déplacement. Faites-vous rembourser le train." onSave={(instruction) => setTask(task.id, { instruction })} />
          {several && (
            <button type="button" className="nn-icon-btn hover:text-danger-text" aria-label={`Retirer la tâche ${index + 1}`} title="Retirer la tâche" onClick={() => void onSave((now) => ({ tasks: now.tasks.filter((item) => item.id !== task.id) }))}><Trash2 className="h-4 w-4" aria-hidden /></button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <BusyButton busy={busy === "download"} disabled={busy !== null} onClick={onDownload}><Download className="h-4 w-4" aria-hidden />Télécharger le test à envoyer</BusyButton>
        <button type="button" className="btn-ghost btn-sm text-accent" disabled={busy !== null} onClick={onPreview}>Voir le test</button>
        <button type="button" className="btn-ghost btn-sm text-accent" onClick={() => void onSave((now) => ({ tasks: [...now.tasks, { id: newId(), title: `Tâche ${now.tasks.length + 1}`, instruction: "", start: null, goals: [], path: [] }] }))}><Plus className="h-4 w-4" aria-hidden />Ajouter une tâche</button>
      </div>
      <Fold title="Plus de réglages">
        {test.tasks.map((task, index) => (
          <div key={task.id} className="flex flex-col gap-3">
            {several && <h3 className="text-sm font-bold text-ink">Tâche {index + 1}</h3>}
            <Field label="Commence sur">
              <select className="input-area" value={task.start ?? ""} onChange={(event) => void setTask(task.id, { start: event.target.value || null })}>
                <option value="">Premier écran du prototype</option>
                {screens.map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
              </select>
            </Field>
            <ScreenList label="Réussie si le participant arrive sur" empty="Aucun écran : c’est lui qui dit avoir terminé" add="Ajouter un écran" screens={screens} value={task.goals} onChange={(goals) => void setTask(task.id, { goals })} />
            <ScreenList ordered label="Chemin attendu" empty="Aucun : les détours ne seront pas signalés" add="Ajouter une étape" screens={screens} value={task.path} onChange={(path) => void setTask(task.id, { path })} />
          </div>
        ))}
        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          {profiles.length > 0 && (
            <Field label="Profil">
              <select className="input-area" value={test.profile ?? ""} onChange={(event) => void onSave({ profile: event.target.value || null })}>
                <option value="">Aucun</option>
                {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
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
        {children}
      </Fold>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-ink-muted">{label}{children}</label>;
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
            {ordered && `${index + 1} · `}{names.get(id) ?? "Écran retiré du prototype"}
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
