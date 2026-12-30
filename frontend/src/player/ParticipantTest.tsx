/**
 * Le test d'un participant, dans le fichier qu'on lui envoie : la consigne, le prototype, puis ses
 * résultats à télécharger et à renvoyer. Rien ne part tout seul : les écrans vus et les clics restent
 * dans ce navigateur (jamais ce qui est tapé), jusqu'au téléchargement. La page fermée en cours de
 * route se rouvre à la même tâche. Styles en ligne uniquement, comme TestShell.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Player, ScaledFrame, inFormat, type PlayerEvent } from "./Player";
import { usePhone } from "./phone";
import type { Device, Model, Scenario } from "./types";

export interface ParticipantTask { id: string; title: string; instruction: string; start: string | null; goals: string[]; path: string[] }
/** What the file of a participant is made with (backend/prototype_api.py, export_test). */
export interface ParticipantSetup {
  project: string;
  test: string;
  /** One per file made: what was started with another file is not taken up again. */
  copy: string;
  version: string;
  version_label: string;
  profile: string | null;
  scenario: Scenario;
  device: Device;
  tasks: ParticipantTask[];
}

interface Event { type: string; t: number; seq: number; [key: string]: unknown }
interface Progress {
  /** This passage, so that its results are not counted twice. */
  run: string;
  started_at: string | null;
  /** The task to do; as many as the tasks: all done. */
  index: number;
  events: Event[];
  comment: string;
}

const FONT = "Roboto, system-ui, -apple-system, 'Segoe UI', sans-serif";
const INK = "#101828";
const MUTED = "#475467";
const button: CSSProperties = { minHeight: 44, padding: "0 18px", borderRadius: 8, border: 0, background: "#0A1A8F", color: "#FFFFFF", font: `500 15px ${FONT}`, cursor: "pointer" };
const quiet: CSSProperties = { ...button, background: "transparent", color: MUTED };
/** Height of the buttons of the test above the mockup, on a phone. */
const PHONE_BAR = 52;
const small: CSSProperties = { minHeight: 40, padding: "0 12px", fontSize: 14 };

const fresh = (): Progress => ({ run: Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join(""), started_at: null, index: 0, events: [], comment: "" });

/** `preview`: seen from ProtoLab, nothing is kept and there is nothing to send back. */
export function ParticipantTest({ model, setup, preview = false }: { model: Model; setup: ParticipantSetup; preview?: boolean }) {
  const place = `protolab-test:${setup.copy}`;
  const progress = useRef<Progress>(null as unknown as Progress);
  if (!progress.current) progress.current = (preview ? null : read(place, setup.tasks.length)) ?? fresh();
  const [index, setIndex] = useState(progress.current.index);
  const [resumed, setResumed] = useState(progress.current.events.length > 0 && index < setup.tasks.length);
  // Opened again once finished: maybe by someone else, on the same computer.
  const [reopened] = useState(index >= setup.tasks.length);
  const [stage, setStage] = useState<"intro" | "run">("intro");
  const [passage, setPassage] = useState(0);
  const [comment, setComment] = useState(progress.current.comment);
  const [saved, setSaved] = useState(false);
  const [restart, setRestart] = useState(false);
  const [help, setHelp] = useState(false);
  const [screen, setScreen] = useState("");
  const task = setup.tasks[index];
  const lastScreen = useRef("");
  const reached = useRef(false);
  // The time spent away from the page does not count: the clock goes on from the last event.
  const last = progress.current.events[progress.current.events.length - 1];
  const origin = useRef(Date.now() - (last?.t ?? 0));

  const dirty = useRef(false);
  const keep = useCallback(() => {
    if (preview || !dirty.current) return;
    dirty.current = false;
    try {
      window.localStorage.setItem(place, JSON.stringify(progress.current));
    } catch {
      // Private window, or no room: the test goes on, it only cannot be taken up again.
    }
  }, [place, preview]);
  useEffect(() => {
    const timer = window.setInterval(keep, 1000);
    window.addEventListener("pagehide", keep);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [keep]);

  const push = useCallback((event: Record<string, unknown> & { type: string }) => {
    const now = progress.current;
    now.events.push({ ...event, seq: now.events.length + 1, t: Date.now() - origin.current });
    dirty.current = true;
  }, []);

  const start = useMemo(() => {
    const known = new Set(model.screens.map((item) => item.id));
    const ofProfile = model.profiles?.find((item) => item.id === setup.profile)?.start;
    return task?.start && known.has(task.start) ? task.start : ofProfile ?? model.start ?? model.screens[0]?.id ?? "";
  }, [model, setup.profile, task]);

  const seen = useCallback((event: PlayerEvent) => {
    if (event.type === "screen") {
      const shown = `${event.screen}|${event.overlay ?? ""}`;
      if (lastScreen.current === shown) return;
      lastScreen.current = shown;
      setScreen(event.screen);
    }
    push({ ...event });
    const at = event.overlay ?? event.screen;
    if (event.type === "screen" && task && !reached.current && task.goals.includes(at)) {
      reached.current = true;
      push({ type: "goal", task: task.id, screen: at });
    }
  }, [push, task]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen, stage, index]);

  const begin = () => {
    const now = progress.current;
    if (!now.started_at) {
      origin.current = Date.now();
      now.started_at = new Date().toISOString();
    } else if (resumed) {
      origin.current = Date.now() - (now.events[now.events.length - 1]?.t ?? 0);
    }
    setResumed(false);
    reached.current = false;
    // The screen first: it is the one the task starts on.
    lastScreen.current = `${start}|`;
    setScreen(start);
    push({ type: "screen", screen: start });
    push({ type: "task_start", task: task.id });
    setStage("run");
  };
  const finish = (gaveUp: boolean) => {
    // Before the prototype closes, which tells its last click.
    setStage("intro");
    setHelp(false);
    setIndex(index + 1);
    window.setTimeout(() => {
      push({ type: "task_end", task: task.id, gave_up: gaveUp });
      progress.current.index = index + 1;
      keep();
    });
  };
  const again = () => {
    progress.current = fresh();
    dirty.current = true;
    keep();
    setComment("");
    setSaved(false);
    setRestart(false);
    setResumed(false);
    setIndex(0);
    setPassage((value) => value + 1);
  };

  const download = () => {
    const { run, started_at, events } = progress.current;
    const results = {
      format: "protolab-resultats", project: setup.project, test: setup.test, run, version: setup.version, version_label: setup.version_label, device: setup.device,
      started_at, screens: Object.fromEntries(model.screens.map((item) => [item.id, item.name])), tasks: setup.tasks, comment: comment.trim(), events,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(results)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `resultats-${run.slice(0, 6)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    setSaved(true);
  };

  const current = model.screens.find((item) => item.id === screen);
  const width = (current ? inFormat(current, setup.device).width : undefined) ?? 390;
  // On a phone the buttons of the test are above the mockup, away from its menu.
  const phone = usePhone(task && stage === "run" ? width : Infinity, PHONE_BAR);

  if (!task) {
    return (
      <Card title={preview ? "Fin du test" : "Merci ! Dernière étape"}>
        {preview ? <p style={{ margin: 0, color: MUTED }}>Ici, le participant dit ce qui l’a gêné, puis télécharge ses résultats pour vous les envoyer.</p> : (
          <>
            <label style={{ display: "flex", flexDirection: "column", gap: 8, font: `500 15px ${FONT}`, color: INK }}>
              Qu’est-ce qui vous a gêné ?
              <textarea rows={3} maxLength={2000} placeholder="Facultatif" value={comment} style={{ border: "1px solid #98A2B3", borderRadius: 8, padding: 10, font: `400 15px ${FONT}`, color: INK, resize: "vertical" }}
                onChange={(event) => { setComment(event.target.value); setSaved(false); progress.current.comment = event.target.value; dirty.current = true; }} />
            </label>
            <button type="button" style={{ ...button, alignSelf: "flex-start" }} onClick={download}>Télécharger mes résultats</button>
            <p role="status" style={{ margin: 0, color: saved ? INK : MUTED }}>{saved
              ? <>Le fichier <b>resultats-{progress.current.run.slice(0, 6)}.json</b> est dans vos téléchargements. Envoyez-le à la personne qui vous a invité.</>
              : "Envoyez ensuite ce fichier à la personne qui vous a invité."}</p>
            {(saved || reopened) && <Restart asked={restart} onAsk={() => setRestart(true)} onConfirm={again}>Faire passer le test à quelqu’un d’autre</Restart>}
          </>
        )}
      </Card>
    );
  }
  if (stage === "intro") {
    return (
      <Card title={resumed ? "Reprenez où vous en étiez" : setup.tasks.length > 1 ? `Ce que vous avez à faire (${index + 1} sur ${setup.tasks.length})` : "Ce que vous avez à faire"}>
        <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 18, lineHeight: 1.55, color: INK }}>{task.instruction}</p>
        {index === 0 && <p style={{ margin: 0, fontSize: 14, color: MUTED }}>C’est le prototype qui est testé, pas vous. Vos clics sont enregistrés, pas ce que vous tapez.</p>}
        <button type="button" autoFocus style={{ ...button, alignSelf: "flex-start" }} onClick={begin}>{resumed ? "Reprendre" : "Commencer"}</button>
        {resumed && <Restart asked={restart} onAsk={() => setRestart(true)} onConfirm={again}>Recommencer depuis le début</Restart>}
      </Card>
    );
  }
  return (
    <div style={{ display: "flex", justifyContent: "center", background: "#E4E7EC", fontFamily: FONT, ...(phone ? { position: "fixed", inset: 0, overflow: "hidden", touchAction: "manipulation" } : { minHeight: "100vh" }) }}>
      <div style={phone ? { width: "100%", marginTop: PHONE_BAR } : { width: "100%", alignSelf: "flex-start", maxWidth: Math.max(width, 390), margin: width < 900 ? "24px 0 96px" : "0 0 72px" }}>
        <ErrorBoundary resetKey={`${passage}:${task.id}`} fallback={<p role="alert" style={{ padding: 24, color: INK }}>Cet écran n’a pas pu s’afficher. Choisissez « Je n’y arrive pas » pour continuer.</p>}>
          <ScaledFrame width={width} maxScale={phone ? 2 : 1}>
            <Player key={`${passage}:${task.id}`} model={model} initialScreen={start} profile={setup.profile} scenario={setup.scenario} device={setup.device} onEvent={seen} height={phone?.height} />
          </ScaledFrame>
        </ErrorBoundary>
      </div>
      <div style={{ position: "fixed", left: 0, right: 0, zIndex: 10, display: "flex", alignItems: "center", gap: 8, pointerEvents: "none", ...(phone ? { top: 0, flexDirection: "column-reverse" } : { bottom: 0, flexDirection: "column", padding: 12 }) }}>
        {help && <p style={{ ...sheet, margin: phone ? "0 12px" : 0, maxWidth: 560, padding: 16, whiteSpace: "pre-wrap", fontSize: 15, lineHeight: 1.5, color: INK }}>{task.instruction}</p>}
        <div style={{ ...sheet, display: "flex", justifyContent: "center", ...(phone ? { boxSizing: "border-box", width: "100%", height: PHONE_BAR, alignItems: "center", whiteSpace: "nowrap", border: 0, borderBottom: "1px solid #E4E7EC", borderRadius: 0, boxShadow: "none" } : { flexWrap: "wrap", gap: 4, padding: 6 }) }}>
          <button type="button" style={{ ...quiet, ...small }} aria-expanded={help} onClick={() => setHelp(!help)}>Consigne</button>
          <button type="button" style={{ ...quiet, ...small }} onClick={() => finish(true)}>Je n’y arrive pas</button>
          <button type="button" style={{ ...button, ...small }} onClick={() => finish(false)}>J’ai terminé</button>
        </div>
      </div>
    </div>
  );
}

const sheet: CSSProperties = { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, boxShadow: "0 8px 24px rgba(16,24,40,.18)", pointerEvents: "auto" };

/** Erases what was recorded: asked twice. */
function Restart({ asked, onAsk, onConfirm, children }: { asked: boolean; onAsk: () => void; onConfirm: () => void; children: ReactNode }) {
  return <button type="button" style={{ ...quiet, ...small, padding: 0, alignSelf: "flex-start", textDecoration: "underline", ...(asked ? { color: "#B42318" } : {}) }} onClick={asked ? onConfirm : onAsk}>{asked ? "Confirmer : les réponses de ce passage seront effacées d’ici" : children}</button>;
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main style={{ minHeight: "100vh", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "#F2F4F7", font: `400 15px/1.5 ${FONT}` }}>
      <div style={{ boxSizing: "border-box", width: "100%", maxWidth: 600, display: "flex", flexDirection: "column", gap: 20, padding: "32px 28px", background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 14 }}>
        <h1 style={{ margin: 0, font: `700 24px/1.3 ${FONT}`, color: INK }}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** What was kept from a passage not finished; null when there is none, or nothing usable. */
function read(place: string, tasks: number): Progress | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(place) ?? "null") as Progress | null;
    return kept && typeof kept.run === "string" && Array.isArray(kept.events) && Number.isInteger(kept.index) && kept.index >= 0 && kept.index <= tasks ? { ...kept, comment: String(kept.comment ?? "") } : null;
  } catch {
    return null;
  }
}
