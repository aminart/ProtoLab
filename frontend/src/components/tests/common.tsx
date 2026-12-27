import type { NoteKind, SessionEvent, TaskResult, TestSession } from "../../lib/types";
import { ErrorBoundary } from "../ErrorBoundary";
import { Player, ScaledFrame, inFormat } from "../../player/Player";
import type { Device, Model } from "../../player/types";

export const RESULTS: { id: TaskResult; label: string; chip: string }[] = [
  { id: "success", label: "Seul", chip: "chip-success" },
  { id: "help", label: "Avec aide", chip: "chip-warning" },
  { id: "fail", label: "Échec", chip: "chip-danger" },
];

export const NOTES: { id: NoteKind; label: string; chip: string }[] = [
  { id: "block", label: "Bloque", chip: "chip-danger" },
  { id: "friction", label: "Gêne", chip: "chip-warning" },
  { id: "help", label: "Aide donnée", chip: "chip-accent" },
  { id: "quote", label: "Verbatim", chip: "" },
  { id: "idea", label: "Idée", chip: "chip-success" },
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
export function ScreenPreview({ model, screen, device = "auto", clicks = [] }: {
  model: Model;
  screen: string;
  device?: Device;
  clicks?: { x: number; y: number; miss: boolean; label?: string }[];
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
        <span
          key={index}
          title={click.label ? `${click.miss ? "Sans effet" : "Clic"} : ${click.label}` : undefined}
          className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#FFFFFF] shadow"
          style={{ left: `${click.x * 100}%`, top: `${click.y * 100}%`, background: click.miss ? "rgba(180,35,24,.75)" : "rgba(47,84,235,.65)" }}
        />
      ))}
    </div>
  );
}
