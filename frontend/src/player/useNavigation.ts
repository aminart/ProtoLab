/** Aller d’un écran à l’autre, en ouvrir un par-dessus, revenir. */
import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback, useRef } from "react";
import { appTransition } from "./motion";
import type { PlayerState } from "./state";
import type { Model, Screen, Transition } from "./types";

export function useNavigation({ model, screens, setState, stateRef, snapshot }: {
  model: Model;
  screens: Map<string, Screen>;
  setState: Dispatch<SetStateAction<PlayerState>>;
  stateRef: MutableRefObject<PlayerState>;
  snapshot: () => void;
}) {
  // How far down each screen was: « Retour » finds it there again.
  const scrolls = useRef(new Map<string, number>());

  const go = useCallback((target: string | null | undefined, options: { overlay?: boolean; transition?: Transition | null } = {}) => {
    const next = target ? screens.get(target) : undefined;
    if (!target || !next) return;
    const asOverlay = Boolean(options.overlay || next.overlay);
    if (options.transition === undefined) options = { ...options, transition: appTransition(model.settings?.transition) };
    if (options.transition?.type === "SMART_ANIMATE" && !asOverlay) snapshot();
    if (!asOverlay) scrolls.current.delete(target);
    setState((current) => {
      if (asOverlay) return current.overlay === target ? current : { ...current, overlay: target, transition: options.transition ?? null };
      if (current.screen === target) return current.overlay ? { ...current, overlay: null } : current;
      return { ...current, screen: target, overlay: null, failed: current.failed.filter((item) => item !== current.screen), history: [...current.history, current.screen], transition: options.transition ?? null };
    });
  }, [screens, model.settings?.transition, snapshot]);

  const back = useCallback(() => {
    const transition = appTransition(model.settings?.transition, true);
    if (transition?.type === "SMART_ANIMATE" && !stateRef.current.overlay) snapshot();
    setState((current) => {
      if (current.overlay) return { ...current, overlay: null };
      if (!current.history.length) return current;
      const history = current.history.slice(0, -1);
      return { ...current, screen: current.history[current.history.length - 1], history, transition };
    });
  }, [model.settings?.transition, snapshot]);

  return { go, back, scrolls };
}

export type Navigation = ReturnType<typeof useNavigation>;
