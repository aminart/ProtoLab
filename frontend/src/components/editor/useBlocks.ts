import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { FreeBlock, FreeScreen, FreeScreensView } from "../../lib/types";
import type { Model, Screen } from "../../player/types";
import { useToast } from "../Toasts";

export interface Blocks {
  /** What a screen can be made of, null while it loads. */
  view: FreeScreensView | null;
  /** The blocks of the screen: all of a free screen, or those added to a mockup of Figma. */
  list: FreeBlock[];
  /** The free screen itself, null for a mockup of Figma. */
  free: FreeScreen | null;
  /** The id of the frame of a free screen, null for a mockup of Figma. */
  root: string | null;
  /** Shown at once in the panel, saved a moment later: typing a text is one change, not one per letter. */
  set: (list: FreeBlock[], now?: boolean) => void;
  setFree: (screen: FreeScreen, now?: boolean) => void;
  /** Saves what is waiting, and waits for it. */
  flush: () => Promise<void>;
}

interface Draft {
  screen: string;
  free?: FreeScreen;
  added?: FreeBlock[];
}

/** The blocks of the screen being edited, and their saving, one change after the other. */
export function useBlocks(projectId: string, model: Model | null, screen: Screen | null, onChanged: () => Promise<void>): Blocks {
  const toast = useToast();
  const [view, setView] = useState<FreeScreensView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const waiting = useRef<{ timer: number; draft: Draft } | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const underway = useRef(0);
  const generated = model?.generated_at;

  // Read again with each version of the prototype (an import, « Annuler »), unless something is being typed.
  useEffect(() => {
    if (!generated) return;
    let current = true;
    api.freeScreens(projectId).then((loaded) => {
      if (!current) return;
      setView(loaded);
      if (!waiting.current && !underway.current) setDraft(null);
    }).catch((error: Error) => { if (current) toast("error", error.message); });
    return () => { current = false; };
  }, [projectId, generated, toast]);

  const flush = useCallback((): Promise<void> => {
    const next = waiting.current;
    if (!next) return saving.current;
    window.clearTimeout(next.timer);
    waiting.current = null;
    underway.current += 1;
    saving.current = saving.current.then(async () => {
      try {
        if (next.draft.free) await api.saveFreeScreen(projectId, next.draft.free);
        else await api.saveAdded(projectId, next.draft.screen, next.draft.added ?? []);
      } catch (error) {
        // What was refused does not stay on the screen as if it were saved.
        if (!waiting.current) setDraft(null);
        toast("error", (error as Error).message);
      } finally {
        underway.current -= 1;
      }
      await onChanged().catch((error: Error) => toast("error", error.message));
    });
    return saving.current;
  }, [projectId, onChanged, toast]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const screenId = screen?.id ?? null;
  // Another screen, or another page: what was waiting is saved first.
  useEffect(() => () => void flushRef.current(), [screenId]);

  const schedule = useCallback((next: Draft, now: boolean) => {
    setDraft(next);
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = { draft: next, timer: window.setTimeout(() => void flushRef.current(), now ? 0 : 500) };
  }, []);

  const own = draft?.screen === screenId ? draft : null;
  const free = screen?.free ? own?.free ?? view?.screens.find((item) => item.id === screen.free) ?? null : null;
  const list = useMemo(() => (screen?.free ? free?.blocks : own?.added ?? view?.added[screenId ?? ""]) ?? [], [screen?.free, free, own, view, screenId]);

  return {
    view, list, free,
    root: screen?.free ? `free_${screen.free}` : null,
    setFree: (next, now = false) => { if (screenId) schedule({ screen: screenId, free: next }, now); },
    set: (next, now = true) => {
      if (!screenId || next === list) return;
      if (screen?.free) {
        if (free) schedule({ screen: screenId, free: { ...free, blocks: next } }, now);
      } else schedule({ screen: screenId, added: next }, now);
    },
    flush,
  };
}
