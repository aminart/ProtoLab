import type { NoteKind, SessionEvent, TaskResult, TestSession } from "../../lib/types";
import { useState, type ReactNode } from "react";
import { ErrorBoundary } from "../ErrorBoundary";
import { Player, ScaledFrame, inFormat } from "../../player/Player";
import type { Device, Model } from "../../player/types";

export const RESULTS: { id: TaskResult; label: string; chip: string }[] = [
  { id: "success", label: "Réussi", chip: "chip-success" },
  { id: "help", label: "Avec aide", chip: "chip-warning" },
  { id: "fail", label: "Pas réussi", chip: "chip-danger" },
];

export const NOTES: { id: NoteKind; label: string; chip: string }[] = [
  { id: "block", label: "Bloque", chip: "chip-danger" },
  { id: "friction", label: "Gêne", chip: "chip-warning" },
  { id: "help", label: "Aide donnée", chip: "chip-accent" },
  { id: "quote", label: "Commentaire", chip: "" },
  { id: "idea", label: "Idée", chip: "chip-success" },
  { id: "note", label: "Note", chip: "" },
];

export const LEVELS = {
  block: { label: "bloque", chip: "chip-danger" },
  friction: { label: "gêne", chip: "chip-warning" },
  fluid: { label: "fluide", chip: "chip-success" },
} as const;

/** 95 000 ms → « 1:35 ». */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 95 000 ms → « 1 min 35 s ». */
export function duration(ms: number | null): string {
  if (ms === null) return "–";
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

export function describeEvent(event: SessionEvent, session: TestSession): string {
  const screen = session.screens[event.overlay ?? event.screen ?? ""] ?? event.screen ?? "";
  const task = session.tasks.find((item) => item.id === event.task)?.title ?? "";
  switch (event.type) {
    case "screen": return `Écran « ${screen} »`;
    case "click": return `Clic sur « ${event.label || "élément"} »`;
    case "miss": return `Clic sans effet sur « ${event.label || "le fond"} »`;
    case "input": return `Saisie dans « ${event.label || "un champ"} »`;
    case "error": return `Saisie refusée : « ${event.label || "champ"} »`;
    case "goal": return "Objectif atteint";
    case "task_start": return `Début : ${task}`;
    case "task_end": return `${event.gave_up ? "Abandon" : "Fin"} : ${task}`;
  }
}

/** A screen shown as an image (nothing in it can be clicked or focused), with the clicks drawn over it. */
export function ScreenPreview({ model, screen, device = "auto", clicks = [], children }: {
  model: Model;
  screen: string;
  device?: Device;
  clicks?: { x: number; y: number; miss: boolean; label?: string }[];
  /** Other marks. */
  children?: ReactNode;
}) {
  const found = model.screens.find((item) => item.id === screen);
  if (!found) return <p className="p-4 text-sm text-ink-muted">Cet écran n’est pas dans cette version du prototype.</p>;
  const width = inFormat(found, device).width;
  return (
    <div className="relative mx-auto w-full overflow-hidden rounded-[10px] bg-[#FFFFFF] shadow-[0_1px_3px_rgba(16,24,40,.18)]" style={{ maxWidth: width }}>
      <div className="pointer-events-none" {...{ inert: "" }}>
        <ErrorBoundary resetKey={screen}>
          <ScaledFrame width={width}>
            <Player key={screen} model={model} initialScreen={screen} mode="edit" device={device} />
          </ScaledFrame>
        </ErrorBoundary>
      </div>
      {clicks.map((click, index) => (
        <span key={index} title={click.label ? `${click.miss ? "Sans effet" : "Clic"} : ${click.label}` : undefined}
          className="absolute -translate-x-1/2 -translate-y-1/2 leading-none" style={{ left: `${click.x * 100}%`, top: `${click.y * 100}%` }}>
          <ClickMark miss={click.miss} />
        </span>
      ))}
      {children}
    </div>
  );
}

/** A click on a screen: a blue dot when it did something, a red cross otherwise (never the colour alone). */
export function ClickMark({ miss }: { miss: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="inline-block shrink-0">
      {miss ? (
        <>
          <path d="M4 4l10 10M14 4L4 14" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
          <path d="M4 4l10 10M14 4L4 14" stroke="#B42318" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <circle cx="9" cy="9" r="7" fill="rgba(47,84,235,.7)" stroke="#FFFFFF" strokeWidth="2" />
      )}
    </svg>
  );
}

export function ClickLegend() {
  return (
    <p className="hint flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="inline-flex items-center gap-1.5"><ClickMark miss={false} />Clic qui a agi</span>
      <span className="inline-flex items-center gap-1.5"><ClickMark miss />Clic sans effet</span>
    </p>
  );
}

/** A text saved when the field is left. */
export function Text({ value, onSave, label, multiline, ...props }: { value: string; onSave: (value: string) => unknown; label: string; multiline?: boolean; id?: string; className?: string; placeholder?: string }) {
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
