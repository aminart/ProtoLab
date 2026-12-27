/**
 * La fenêtre du participant : la consigne, le prototype figé en plein écran, puis une question de
 * facilité après chaque tâche. Elle envoie à ProtoLab les écrans vus et les clics, jamais ce qui est
 * tapé, et reçoit en retour les ordres de l'animateur.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { SessionEvent, TestSession } from "../../lib/types";
import { Player, ScaledFrame, inFormat, type PlayerEvent } from "../../player/Player";
import type { Model } from "../../player/types";
import { ErrorBoundary } from "../ErrorBoundary";

type Stage = "intro" | "run" | "ease" | "thanks";
type Outgoing = SessionEvent & { seq: number; ease?: number };

export function ParticipantPage({ projectId, sessionId }: { projectId: string; sessionId: string }) {
  const [session, setSession] = useState<TestSession | null>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.session(projectId, sessionId)
      .then(async (loaded) => {
        setModel(await api.version(projectId, loaded.version_id));
        setSession(loaded);
      })
      .catch((reason: Error) => setError(reason.message));
  }, [projectId, sessionId]);
  if (error) return <Card title="Impossible d’ouvrir la séance"><p className="text-ink-muted">{error}</p></Card>;
  if (!session || !model) return <Card title="Un instant…" />;
  return <Running projectId={projectId} session={session} model={model} />;
}

function Running({ projectId, session, model }: { projectId: string; session: TestSession; model: Model }) {
  // Reloaded in the middle of a session: back to the first task not finished.
  const [index, setIndex] = useState(() => session.runs.filter((run) => run.finished).length);
  const task = session.tasks[index];
  const [stage, setStage] = useState<Stage>(session.ended_at || !session.tasks[index] ? "thanks" : "intro");
  const [showInstruction, setShowInstruction] = useState(false);
  const [offline, setOffline] = useState(false);
  const [screen, setScreen] = useState("");
  const gaveUp = useRef(false);
  const queue = useRef<Outgoing[]>([]);
  const seq = useRef(session.last_seq);
  const origin = useRef(session.started_at ? Date.parse(session.started_at) : 0);
  const lastScreen = useRef("");
  const reached = useRef(false);
  const command = useRef(session.command?.seq ?? 0);
  const sending = useRef<Promise<void> | null>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  const push = useCallback((event: Omit<Outgoing, "seq" | "t">) => {
    if (!origin.current) origin.current = Date.now();
    queue.current.push({ ...event, seq: ++seq.current, t: Date.now() - origin.current });
  }, []);

  const finish = useCallback((abandon: boolean) => {
    gaveUp.current = abandon;
    setShowInstruction(false);
    setStage("ease");
  }, []);

  const flush = useCallback((): Promise<void> => {
    if (sending.current) return sending.current;
    const batch = queue.current.slice(0, 400);
    const work = api.recordEvents(projectId, session.id, batch)
      .then((answer) => {
        queue.current = queue.current.filter((event) => event.seq > answer.last_seq);
        setOffline(false);
        if (answer.ended) return setStage("thanks");
        if (answer.command && answer.command.seq > command.current) {
          command.current = answer.command.seq;
          if (stageRef.current === "run") finish(false);
        }
      })
      .catch(() => setOffline(true))
      .finally(() => { sending.current = null; });
    sending.current = work;
    return work;
  }, [projectId, session.id, finish]);

  useEffect(() => {
    if (stage === "thanks") return;
    const timer = window.setInterval(() => void flush(), 1500);
    return () => window.clearInterval(timer);
  }, [flush, stage === "thanks"]);

  // The window closed: what was not sent yet still goes.
  useEffect(() => {
    const leave = () => {
      if (!queue.current.length) return;
      void fetch(`/api/projects/${encodeURIComponent(projectId)}/sessions/${session.id}/events`, {
        method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: queue.current.slice(0, 200) }),
      }).catch(() => undefined);
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [projectId, session.id]);

  const start = useMemo(() => {
    const known = new Set(model.screens.map((item) => item.id));
    const ofProfile = model.profiles?.find((item) => item.id === session.profile)?.start;
    return task?.start && known.has(task.start) ? task.start : ofProfile ?? model.start ?? model.screens[0]?.id ?? "";
  }, [model, session.profile, task]);

  const seen = useCallback((event: PlayerEvent) => {
    const shown = `${event.screen}|${event.overlay ?? ""}`;
    if (event.type === "screen") {
      if (lastScreen.current === shown) return;
      lastScreen.current = shown;
      setScreen(event.screen);
    }
    push(event);
    if (event.type === "screen" && task && !reached.current && task.goals.includes(event.overlay ?? event.screen)) {
      reached.current = true;
      push({ type: "goal", task: task.id, screen: event.overlay ?? event.screen });
    }
  }, [push, task]);

  const begin = () => {
    reached.current = false;
    // The screen first: it is the one the task starts on.
    lastScreen.current = `${start}|`;
    setScreen(start);
    push({ type: "screen", screen: start });
    push({ type: "task_start", task: task.id });
    setStage("run");
    void flush();
  };

  const next = async (ease?: number) => {
    push({ type: "task_end", task: task.id, gave_up: gaveUp.current, ...(ease ? { ease } : {}) });
    const last = index + 1 >= session.tasks.length;
    if (!last) {
      setIndex(index + 1);
      setStage("intro");
      void flush();
      return;
    }
    setStage("thanks");
    // Everything sent before the session closes: nothing is recorded after.
    for (let attempt = 0; attempt < 10 && queue.current.length; attempt++) {
      await flush();
      if (queue.current.length) await new Promise((resolve) => window.setTimeout(resolve, 500));
    }
    await api.updateSession(projectId, session.id, { ended: true }).catch(() => setOffline(true));
  };

  if (stage === "thanks" || !task) {
    return (
      <Card title="Merci pour votre aide">
        <p className="text-ink-muted">{offline ? "La fin de la séance n’a pas pu être enregistrée. Gardez cette fenêtre ouverte et prévenez l’animateur." : "La séance est terminée. Vous pouvez fermer cette fenêtre."}</p>
      </Card>
    );
  }
  if (stage === "intro") {
    return (
      <Card title={task.instruction ? `Tâche ${index + 1} sur ${session.tasks.length}` : task.title}>
        <p className="whitespace-pre-wrap text-[17px] leading-relaxed text-ink">{task.instruction || "L’animateur vous explique ce que vous avez à faire."}</p>
        {index === 0 && <p className="text-sm text-ink-muted">C’est le prototype qui est testé, pas vous. Dites à voix haute ce que vous cherchez et ce qui vous surprend. Vos clics sont enregistrés, pas ce que vous tapez.</p>}
        <button type="button" autoFocus className="btn-primary self-start px-6" onClick={begin}>Commencer</button>
      </Card>
    );
  }
  if (stage === "ease") {
    return (
      <Card title="Cette tâche était…">
        <div className="flex flex-wrap gap-2" role="group" aria-label="De 1, très difficile, à 7, très facile">
          {[1, 2, 3, 4, 5, 6, 7].map((value) => (
            <button key={value} type="button" className="btn-secondary h-12 w-12 px-0 text-base" aria-label={`${value} sur 7`} onClick={() => void next(value)}>{value}</button>
          ))}
        </div>
        <div className="flex max-w-[380px] justify-between text-sm text-ink-muted"><span>Très difficile</span><span>Très facile</span></div>
        <button type="button" className="btn-ghost btn-sm self-start" onClick={() => void next()}>Passer cette question</button>
      </Card>
    );
  }
  const current = model.screens.find((item) => item.id === screen);
  const width = (current ? inFormat(current, session.device).width : undefined) ?? 390;
  return (
    <div className="flex min-h-screen justify-center bg-[#E4E7EC]">
      <div className="w-full self-start" style={{ maxWidth: Math.max(width, 390), margin: width < 900 ? "24px 0 96px" : "0 0 72px" }}>
        <ErrorBoundary resetKey={task.id}>
          <ScaledFrame width={width}>
            <Player key={task.id} model={model} initialScreen={start} profile={session.profile} scenario={session.scenario} device={session.device} onEvent={seen} />
          </ScaledFrame>
        </ErrorBoundary>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 p-3">
        {showInstruction && <p className="card max-w-[560px] whitespace-pre-wrap p-4 text-[15px] text-ink shadow-lg">{task.instruction || task.title}</p>}
        {offline && <p className="chip chip-danger" role="alert">L’enregistrement est interrompu : prévenez l’animateur.</p>}
        <div className="card flex flex-wrap justify-center gap-1 p-1.5 shadow-lg">
          <button type="button" className="btn-ghost btn-sm" aria-expanded={showInstruction} onClick={() => setShowInstruction(!showInstruction)}>Revoir la consigne</button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => finish(true)}>Je n’y arrive pas</button>
          <button type="button" className="btn-primary btn-sm" onClick={() => finish(false)}>J’ai terminé</button>
        </div>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-3 p-4">
      <div className="card flex w-full max-w-[600px] flex-col gap-5 p-7 sm:p-9">
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {children}
      </div>
    </main>
  );
}
