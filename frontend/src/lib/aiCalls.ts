import { useEffect, useRef, useSyncExternalStore } from "react";

/** Ce que le serveur dit du modèle pendant une demande (backend/ai_activity.py). */
export interface AiActivity {
  phase: "prepare" | "wait" | "think" | "write";
  model: string;
  attempt: number;
  received: number;
  seconds: number;
  silent: number;
  /** Le service répond-il à autre chose pendant que le modèle se tait ? null : pas demandé. */
  alive: boolean | null;
}

/** Où la demande a été faite : l'endroit montre son avancement, sinon la carte en bas de l'écran. */
export type AiPlace = "chat" | "react" | "other";

export interface AiCall {
  id: string;
  place: AiPlace;
  started: number;
  activity: AiActivity | null;
  stopping: boolean;
}

/** La demande a été arrêtée : ce n'est pas une panne. */
export class AiStopped extends Error {}

const POLL_MS = 1000;
let calls: AiCall[] = [];
let shown: Partial<Record<AiPlace, number>> = {};
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const change = (id: string, patch: Partial<AiCall>) => {
  calls = calls.map((call) => (call.id === id ? { ...call, ...patch } : call));
  publish();
};
const url = (id: string) => `/api/ai/activity/${id}`;

/** Suit une demande à l'IA du début à la fin. `send` reçoit le nom à donner à la demande. */
export async function followAi<T>(place: AiPlace, send: (id: string) => Promise<T>): Promise<T> {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  calls = [...calls, { id, place, started: Date.now(), activity: null, stopping: false }];
  publish();
  let asking = false;
  const timer = window.setInterval(async () => {
    if (asking) return;
    asking = true;
    try {
      const response = await fetch(url(id));
      const activity = response.ok ? ((await response.json()) as AiActivity | null) : null;
      if (activity) change(id, { activity });
    } catch {
      // The request itself says what happened to the server.
    } finally {
      asking = false;
    }
  }, POLL_MS);
  try {
    return await send(id);
  } finally {
    window.clearInterval(timer);
    calls = calls.filter((call) => call.id !== id);
    publish();
  }
}

export async function stopAi(id: string): Promise<void> {
  change(id, { stopping: true });
  const response = await fetch(`${url(id)}/stop`, { method: "POST" }).catch(() => null);
  if (!response?.ok) change(id, { stopping: false });
}

const latest = (among: AiCall[]) => among[among.length - 1] ?? null;

/** La demande en cours à cet endroit, qui se charge de la montrer. */
export function useAiCallAt(place: AiPlace): AiCall | null {
  const call = useSyncExternalStore(subscribe, () => latest(calls.filter((item) => item.place === place)));
  useEffect(() => {
    shown = { ...shown, [place]: (shown[place] ?? 0) + 1 };
    publish();
    return () => {
      shown = { ...shown, [place]: (shown[place] ?? 1) - 1 };
      publish();
    };
  }, [place]);
  return call;
}

/** La demande en cours qu'aucun endroit de la page ne montre. */
export const useHiddenAiCall = () => useSyncExternalStore(subscribe, () => latest(calls.filter((item) => !shown[item.place])));

/** Le temps écoulé, en clair. */
export const elapsed = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")}`);

const SLOW_SECONDS = 8;

/** Ce que fait le modèle, en une phrase ; `trouble` quand le service ne répond plus. */
export function tellAi(activity: AiActivity | null): { text: string; hint?: string; trouble?: boolean } {
  if (!activity || activity.phase === "prepare") return { text: "Préparation de la demande…" };
  const { model, phase, alive, silent } = activity;
  if (alive === false) return { text: "Le service IA ne répond plus", hint: "Vérifiez qu’il est bien lancé, ou arrêtez la demande.", trouble: true };
  const again = activity.attempt > 1 ? `, essai ${activity.attempt}` : "";
  const count = `${activity.received.toLocaleString("fr-FR")} caractères`;
  if (phase === "think") return { text: `${model} réfléchit${again} · ${count}` };
  if (phase === "write") return { text: `${model} écrit sa réponse${again} · ${count}` };
  if (silent < SLOW_SECONDS) return { text: `Demande envoyée à ${model}${again}` };
  return {
    text: `${model} n’a encore rien écrit${again}`,
    hint: alive ? "La connexion fonctionne. Le modèle se charge ou lit la demande, ce qui peut prendre quelques minutes sur un poste." : undefined,
  };
}

/** Garde la dernière valeur, pour la lire après une longue attente. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
