/**
 * Lecteur du prototype : affiche un écran du modèle et le fait fonctionner (champs, boutons,
 * listes liées aux données, navigation). Un seul magasin de données pour tout le prototype :
 * ce que le participant crée sur un écran se retrouve sur les suivants. « Réinitialiser » repart
 * du jeu de départ figé.
 *
 * Styles en ligne uniquement (pas de Tailwind) : le même composant sert dans l'app et dans
 * l'export HTML autonome.
 */
import { type CSSProperties, forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useFonts } from "./fonts";
import { edgeBack, usePull } from "./gestures";
import { animation, type Bar, barMotion, crossing, motionTime } from "./motion";
import { drawnLabel, inFormat, isSecret, walkNodes } from "./nodes";
import { playerCss } from "./playerCss";
import type { Names } from "./rules";
import type { PlayerEnv } from "./screen/env";
import { renderScreen } from "./screen/renderScreen";
import { initialState, type PlayerState, rememberedState } from "./state";
import { allTables, memoryPlace, writeMemory } from "./tables";
import type { Device, Model, OverlaySettings, PNode, Scenario, Screen, Transition } from "./types";
import { useFigmaActions } from "./useFigmaActions";
import { useNavigation } from "./useNavigation";
import { type PlayerEvent, useRecorder } from "./useRecorder";
import { useSmartMotion } from "./useSmartMotion";

// The other files of the app and of the exports take these from here.
export { inFormat } from "./nodes";
export { ScaledFrame } from "./ScaledFrame";
export type { PlayerEvent } from "./useRecorder";

export interface PlayerHandle {
  goTo: (screenId: string) => void;
  reset: () => void;
  /** Changes a variable of the prototype during the test. */
  setVariable: (name: string, value: unknown) => void;
  /** The variables as they are now. */
  variables: () => Record<string, unknown>;
  /** The screen under a point of the window, and where on it (0 to 1). */
  pointAt: (x: number, y: number) => { screen: string; x: number; y: number } | null;
  /** Where a screen is in the window, whole; null when it is not shown. */
  boxOf: (screenId: string) => DOMRect | null;
}

const OVERLAY_ALIGN: Record<OverlaySettings["position"], CSSProperties> = {
  CENTER: { alignItems: "center", justifyContent: "center", padding: 16 },
  TOP_LEFT: { alignItems: "flex-start", justifyContent: "flex-start" },
  TOP_CENTER: { alignItems: "flex-start", justifyContent: "center", paddingTop: 12 },
  TOP_RIGHT: { alignItems: "flex-start", justifyContent: "flex-end" },
  BOTTOM_LEFT: { alignItems: "flex-end", justifyContent: "flex-start" },
  BOTTOM_CENTER: { alignItems: "flex-end", justifyContent: "center" },
  BOTTOM_RIGHT: { alignItems: "flex-end", justifyContent: "flex-end" },
};

export const Player = forwardRef<PlayerHandle, {
  model: Model;
  initialScreen?: string | null;
  showHotspots?: boolean;
  onScreenChange?: (screenId: string) => void;
  /** « edit » : un clic sélectionne l'élément au lieu de l'activer. */
  mode?: "test" | "edit";
  /** In edit mode: without the layers hidden at the start, as Figma draws the screen. */
  asDrawn?: boolean;
  selected?: string | null;
  onSelect?: (node: PNode | null) => void;
  /** Test scenario: as designed, empty lists, loading, or a failing service. */
  scenario?: Scenario;
  /** Test profile: its start screen, and the elements shown to it only. */
  profile?: string | null;
  /** Format shown when a screen has two (mobile and desktop). */
  device?: Device;
  /** What the participant of a user test does: never the values typed, only the names of the fields. */
  onEvent?: (event: PlayerEvent) => void;
  /** On a phone: the height to fill, in px of the mockup. The screen scrolls inside, its bars stay in view. */
  height?: number | null;
  /** Keeps the data on this device from one visit to the next, until « Réinitialiser ». Never in a user test. */
  remember?: boolean;
}>(function Player({ model, initialScreen, showHotspots, onScreenChange, mode = "test", asDrawn = false, selected = null, onSelect, scenario = "normal", profile = null, device = "auto", onEvent, height = null, remember = false }, ref) {
  const place = useMemo(() => (remember && mode !== "edit" ? memoryPlace(model) : null), [model, remember, mode]);
  const [state, setState] = useState<PlayerState>(() => rememberedState(model, initialScreen, profile, mode === "edit", place));
  // Element clicked while it loads (a button that turns), before its action runs.
  const [busy, setBusy] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  // Said by a rule: neither good nor bad news.
  const [notice, setNotice] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [editHover, setEditHover] = useState<string | null>(null);
  // Passwords shown in clear (the eye of the field).
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  // A drag in progress: a « drag » interaction of Figma, or a carousel dragged with the mouse.
  const dragStart = useRef<{ x: number; y: number; id: string } | null>(null);
  // Drag and drop of a list item: what is dragged, and where it would land.
  const dragged = useRef<{ entity: string; id: string; list: string } | null>(null);
  const [dropAt, setDropAt] = useState<{ list: string; index: number } | null>(null);
  // The latest drop place, read when the finger lifts (the state of the render may be older).
  const dropRef = useRef<{ list: string; index: number } | null>(null);
  // How to move a record into each list shown (screen and overlay each have their own).
  const movers = useRef(new Map<string, (list: string, index: number) => void>());
  // A drag with the finger just ended: the tap that follows is not a click.
  const touchDragged = useRef(false);
  const panning = useRef<{ el: HTMLElement; x: number; left: number; moved: boolean; snap: string; behavior: string } | null>(null);
  // The last field told as filled.
  const inputSeen = useRef("");
  const editing = mode === "edit";
  const screens = useMemo(() => new Map(model.screens.map((screen) => [screen.id, inFormat(screen, device)])), [model, device]);
  // The screen that goes away, kept while the next one comes in.
  const [leaving, setLeaving] = useState<{ screen: string; transition: Transition } | null>(null);
  const [shownScreen, setShownScreen] = useState(state.screen);
  if (state.screen !== shownScreen) {
    setShownScreen(state.screen);
    const cleared = !editing && screens.get(shownScreen)?.clears;
    if (cleared) setState((current) => ({ ...current, data: { ...current.data, [cleared]: [] } }));
    setLeaving(!editing && !state.overlay && state.transition && state.transition.type !== "INSTANT" ? { screen: shownScreen, transition: state.transition } : null);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), motionTime(leaving.transition) + 60);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const tables = useMemo(() => allTables(model), [model]);
  const lasting = useMemo(() => new Set(model.lasting ?? []), [model]);
  // Passwords stay out of what is kept.
  const secrets = useMemo(() => {
    const names = new Set<string>();
    for (const screen of model.screens) walkNodes(screen.root, (node) => {
      const field = screen.behaviors.fields?.[node.id]?.field;
      if (field && isSecret(node)) names.add(field);
    });
    return names;
  }, [model]);
  useEffect(() => {
    if (!place) return;
    const timer = window.setTimeout(() => writeMemory(place, {
      data: state.data, vars: state.vars,
      fvars: Object.fromEntries(Object.entries(state.fvars).filter(([id]) => lasting.has(id))),
      typed: Object.fromEntries(Object.entries(state.typed).filter(([name]) => !secrets.has(name))),
    }), 150);
    return () => window.clearTimeout(timer);
  }, [place, lasting, secrets, state.data, state.vars, state.fvars, state.typed]);
  useFonts(model);

  const entities = useMemo(() => new Map(model.entities.map((entity) => [entity.name, entity])), [model]);

  useEffect(() => {
    // A new model (regenerated prototype): keep the screen when it still exists, restart the data.
    setState((current) => rememberedState(model, current.screen, undefined, editing, place));
  }, [model]);

  useEffect(() => {
    onScreenChange?.(state.screen);
  }, [state.screen, onScreenChange]);

  const { pending, send, recordClick, recorders, placeRef } = useRecorder({ onEvent, state, stateRef, screens, rootRef, editing, height });
  const { lastClick, variantFlip, snapshot } = useSmartMotion({ rootRef, state, editing });
  const { go, back, scrolls } = useNavigation({ model, screens, setState, stateRef, snapshot });
  const { runFigma, closeTemporary, temporary } = useFigmaActions({ model, screens, state, setState, stateRef, rootRef, editing, tables, lasting, go, back, variantFlip, pending });

  useImperativeHandle(ref, () => ({
    goTo: (screenId: string) => {
      scrolls.current.delete(screenId);
      setState((current) => ({ ...current, screen: screenId, overlay: null, transition: null, history: [...current.history, current.screen] }));
    },
    reset: () => {
      scrolls.current.clear();
      if (place) writeMemory(place, null);
      setState(initialState(model, null, profile));
    },
    setVariable: (name: string, value: unknown) => setState((current) => ({ ...current, vars: { ...current.vars, [name]: value } })),
    variables: () => stateRef.current.vars,
    pointAt: (x: number, y: number) => {
      for (const element of document.elementsFromPoint(x, y)) {
        const holder = rootRef.current?.contains(element) ? element.closest<HTMLElement>("[data-pl-screen]") : null;
        const box = holder && placeRef.current(holder);
        if (!holder || !box?.width || !box.height) continue;
        return { screen: holder.dataset.plScreen!, x: Math.min(1, Math.max(0, (x - box.left) / box.width)), y: Math.min(1, Math.max(0, (y - box.top) / box.height)) };
      }
      return null;
    },
    boxOf: (screenId: string) => {
      const holder = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-screen]") ?? [])].find((item) => item.dataset.plScreen === screenId && !item.classList.contains("pl-bar"));
      return holder ? placeRef.current(holder) : null;
    },
  }), [model, profile, place]);

  // Loading scenario: every screen shows its skeleton for a moment.
  useEffect(() => {
    if (scenario !== "loading" || editing) return setLoading(false);
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 1200);
    return () => window.clearTimeout(timer);
  }, [scenario, editing, state.screen, state.overlay]);

  useEffect(() => {
    if (!alert) return;
    const timer = window.setTimeout(() => setAlert(null), 4000);
    return () => window.clearTimeout(timer);
  }, [alert]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** What the rules of a screen can speak of. */
  const ruleNames = useMemo(() => new Map<string, Names>(), [model]);
  const phone = Boolean(height) && !editing;
  const pull = usePull(phone && model.settings?.gestures !== false, model.theme.primary);

  // A test scenario shows the state of the screen drawn for it, when the tree has one
  // (« Mes demandes · vide » in the empty scenario), instead of emptying the screen itself.
  const scenarioState = (screen: Screen | undefined) => {
    if (!screen || editing) return screen;
    const card = (screen.state_of && screens.get(screen.state_of)) || screen;
    const stateFor = (kind: Scenario) => {
      const found = card.states?.find((item) => item.scenario === kind);
      return found && screens.get(found.id);
    };
    // The basket: its empty state while there is nothing in it, whatever the scenario; filled, the screen itself.
    const listed = Object.values(card.behaviors.lists ?? {}).map((list) => state.data[list.entity] ?? []);
    const none = listed.length > 0 && listed.every((records) => !records.length);
    if (none && stateFor("empty")) return stateFor("empty");
    if (screen !== card && screen === stateFor("empty") && scenario !== "empty" && Object.values(card.behaviors.lists ?? {}).some((list) => model.starts_empty?.includes(list.entity))) return card;
    // Refused by a special case of the button (« Mot de passe incorrect »).
    if (state.failed.includes(card.id) && stateFor("error")) return stateFor("error");
    if (scenario === "normal") return screen;
    // The « erreur » state shows once an action of the screen failed; « vide » and « chargement » at once.
    if (scenario === "error") return screen;
    const drawn = screen.states?.find((item) => item.scenario === scenario);
    return (drawn && screens.get(drawn.id)) || screen;
  };
  const mainScreen = scenarioState(screens.get(state.screen));
  const overlayScreen = state.overlay ? screens.get(state.overlay) : undefined;

  useEffect(() => {
    const delay = overlayScreen?.overlay?.auto_close;
    if (!delay || editing) return;
    const timer = window.setTimeout(() => setState((current) => (current.overlay === overlayScreen?.id ? { ...current, overlay: null } : current)), delay);
    return () => window.clearTimeout(timer);
  }, [overlayScreen, editing]);

  const env: PlayerEnv = {
    model, state, setState, stateRef, screens, entities, tables, lasting, ruleNames, editing, asDrawn, selected, onSelect, scenario, profile, height,
    loading, busy, setBusy, hovered, setHovered, pressed, setPressed, focused, setFocused, editHover, setEditHover, revealed, setRevealed, setAlert,
    setNotice, dropAt, setDropAt, dropRef, dragStart, dragged, movers, touchDragged, panning, inputSeen, lastClick, scrolls, go, back, runFigma,
    closeTemporary, send, recordClick, pull,
  };

  if (!mainScreen) {
    return <div style={{ padding: 24, fontFamily: "system-ui, sans-serif", color: "#475467" }}>Aucun écran à afficher.</div>;
  }
  const main = renderScreen(env, mainScreen);
  const mainDrawn = main.draw();
  const leavingScreen = leaving && leaving.transition.type !== "SMART_ANIMATE" ? scenarioState(screens.get(leaving.screen)) : undefined;
  const left = leavingScreen && leavingScreen.id !== mainScreen.id ? renderScreen(env, leavingScreen) : null;
  const leftDrawn = left?.draw();
  const motion = leaving ? crossing(leaving.transition) : null;
  // The same bar on both screens: it stays still while they move behind it.
  const alike = (bar: Bar, others: Bar[]) => others.some((other) => other.bottom === bar.bottom && other.name === bar.name && Math.abs(parseFloat(other.height) - parseFloat(bar.height)) <= 2);
  const edge = "0 0 24px rgba(16,24,40,.14)";
  const settings = overlayScreen?.overlay ?? { position: "CENTER" as const, background: "rgba(16, 24, 40, 0.45)", close_outside: true };
  const closeOverlay = () => setState((current) => ({ ...current, overlay: null }));

  // Edit mode without a mouse: the arrows go from one element to the next, Enter selects it.
  const targets = () => [...new Set([...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-target]") ?? [])].map((element) => element.dataset.plTarget!))];
  const nodeOf = (id: string | null): PNode | null => {
    let found: PNode | null = null as PNode | null;
    if (id) walkNodes(mainScreen.root, (node) => { if (node.id === id) found = node; });
    return found;
  };
  const point = (id: string | undefined) => {
    if (!id) return;
    setEditHover(id);
    [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-pl-target]") ?? [])].find((element) => element.dataset.plTarget === id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const pointed = editing && onSelect ? nodeOf(editHover) : null;
  const keyboard = editing && onSelect ? {
    tabIndex: 0,
    role: "group",
    "aria-label": `Aperçu de « ${mainScreen.name} » : flèches pour aller d’un élément à l’autre, Entrée pour le régler`,
    onFocus: (event: React.FocusEvent<HTMLElement>) => { if (event.target === event.currentTarget && event.target.matches(":focus-visible")) point(editHover ?? selected ?? targets()[0]); },
    onBlur: () => setEditHover(null),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.altKey) return; // the editor moves the selected element
      const ids = targets();
      const at = ids.indexOf(editHover ?? selected ?? "");
      const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 }[event.key];
      if (next !== undefined) {
        event.preventDefault();
        point(ids[Math.min(Math.max(next, 0), ids.length - 1)]);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (pointed) onSelect(pointed);
      } else if (event.key === "Escape") onSelect(null);
    },
  } : {};

  return (
    <div
      ref={rootRef}
      className={`pl-root${showHotspots && !editing ? " pl-hotspots" : ""}${editing ? " pl-edit" : ""}`}
      data-screen={mainScreen.id}
      style={{ position: "relative", overflow: "hidden", textAlign: "left", ...(height && !editing ? { height } : {}) }}
      onMouseLeave={() => setEditHover(null)}
      {...recorders}
      {...(phone && model.settings?.gestures !== false ? edgeBack(state.history.length > 0 || Boolean(state.overlay), back) : {})}
      {...keyboard}
    >
      {editing && onSelect && (
        <span aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>
          {pointed ? drawnLabel(pointed) || pointed.name : ""}
        </span>
      )}
      <style>{playerCss(model.theme.primary)}</style>
      <div key={`screen:${mainScreen.id}`} data-pl-screen={state.screen} className={`pl-anim${loading ? " pl-loading" : ""}`} style={motion ? { position: "relative", zIndex: 1, ...(left && !motion.leavesOver ? { boxShadow: edge } : {}), ...motion.enter } : undefined}>
        {mainDrawn}
      </div>
      {left && (
        <div key={`screen:${leavingScreen!.id}`} className="pl-leave" aria-hidden {...{ inert: "" }}
          style={{ position: "absolute", top: 0, left: 0, zIndex: motion!.leavesOver ? 3 : 0, pointerEvents: "none", ...(motion!.leavesOver ? { boxShadow: edge } : {}), ...motion!.leave }}>
          {leftDrawn}
        </div>
      )}
      {!editing && main.bars.map((bar) => (
        <div key={`bar:${bar.bottom}:${bar.name}`} data-pl-screen={state.screen} data-pl-side={bar.bottom ? "bottom" : "top"} className="pl-bar"
          style={{ ...bar.style, zIndex: 5, ...(motion && left && !alike(bar, left.bars) ? { zIndex: 2, ...barMotion(motion.enter, bar) } : {}) }}>
          {bar.node}
        </div>
      ))}
      {left?.bars.filter((bar) => !alike(bar, main.bars)).map((bar) => (
        <div key={`left:${bar.bottom}:${bar.name}`} className="pl-leave" aria-hidden {...{ inert: "" }}
          style={{ ...bar.style, zIndex: motion!.leavesOver ? 4 : 0, pointerEvents: "none", ...barMotion(motion!.leave, bar) }}>
          {bar.node}
        </div>
      ))}
      {alert && (
        <div role="alert" style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 30, maxWidth: "calc(100% - 24px)",
          background: "#B42318", color: "#FFFFFF", borderRadius: 10, padding: "10px 14px", font: `500 14px ${model.theme.font}`, boxShadow: "0 8px 24px rgba(16,24,40,.2)" }}>
          {alert}
        </div>
      )}
      {notice && (
        <div role="status" style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 30, maxWidth: "calc(100% - 24px)", whiteSpace: "pre-wrap",
          background: "#1D2939", color: "#FFFFFF", borderRadius: 10, padding: "10px 14px", font: `500 14px ${model.theme.font}`, boxShadow: "0 8px 24px rgba(16,24,40,.2)" }}>
          {notice}
        </div>
      )}
      {overlayScreen && (
        <div
          style={{ position: "absolute", inset: 0, zIndex: 20, display: "flex", background: settings.background ?? "transparent", ...OVERLAY_ALIGN[settings.position],
            // Opened while hovering (a tooltip, a menu): the pointer stays on the layer under it.
            ...(temporary.current === overlayScreen.id ? { pointerEvents: "none" as const } : {}) }}
          onClick={settings.close_outside && !editing ? closeOverlay : undefined}
          data-overlay={overlayScreen.id}
        >
          <div className="pl-anim" data-pl-screen={overlayScreen.id} style={{ maxWidth: "100%", maxHeight: "100%", overflow: "auto", ...(animation(state.transition) ?? { animation: "pl-fade 160ms ease-out both" }) }} onClick={(event) => event.stopPropagation()}>
            {renderScreen(env, overlayScreen, true).draw()}
          </div>
        </div>
      )}
    </div>
  );
});
