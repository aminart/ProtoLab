/**
 * Mode test : le prototype seul, en plein écran, pour un participant. Les commandes de
 * l'animateur (réinitialiser, aller à un écran, quitter) restent discrètes, en bas à droite.
 * Utilisé dans l'app et dans l'export HTML autonome : styles en ligne uniquement.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Player, ScaledFrame, inFormat, type PlayerHandle } from "./Player";
import { useBarColour, usePhone } from "./phone";
import type { Device } from "./types";
import type { AutomaticItem, Model, Scenario } from "./types";
import type { PlayerEvent } from "./useRecorder";
import { follow, type Reaction } from "./why";

export const SCENARIOS: [Scenario, string][] = [
  ["normal", "Comme prévu"],
  ["empty", "Listes vides"],
  ["loading", "Chargement lent"],
  ["error", "Service en panne"],
];

/** Profile and scenario given in the address of an exported file: ?profil=manager&scenario=error. */
function fromAddress(model: Model): { profile: string | null; scenario: Scenario } {
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const profile = params.get("profil");
  const scenario = params.get("scenario") as Scenario | null;
  return {
    profile: model.profiles?.some((item) => item.id === profile) ? profile : null,
    scenario: SCENARIOS.some(([value]) => value === scenario) ? scenario! : "normal",
  };
}

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const control: CSSProperties = {
  minHeight: 36, padding: "0 12px", borderRadius: 8, border: "1px solid rgba(16,24,40,.14)", background: "#FFFFFF", color: "#1D2939",
  font: `500 13px ${FONT}`, cursor: "pointer", boxShadow: "0 1px 2px rgba(16,24,40,.08)",
};

export function TestShell({ model, start = null, onExit, onAutomatic }: {
  model: Model;
  /** Where to begin, instead of the first screen. */
  start?: string | null;
  onExit?: () => void;
  /** Turns on or off what the prototype does by itself. In ProtoLab only: neither in a version, nor in an exported file. */
  onAutomatic?: (screen: string, ids: string[], on: boolean) => Promise<void>;
}) {
  const player = useRef<PlayerHandle>(null);
  const [screen, setScreen] = useState(start ?? model.start ?? model.screens[0]?.id ?? "");
  const [confirmReset, setConfirmReset] = useState(false);
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState(false);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const lately = useRef<Reaction[]>([]);
  const explains = Boolean(onAutomatic && model.automatic);
  const onEvent = useCallback((event: PlayerEvent) => {
    lately.current = follow(model, lately.current, event);
    // The last reaction stays, until another one.
    if (lately.current.length) setReactions(lately.current);
  }, [model]);
  const [session, setSession] = useState(() => fromAddress(model));
  const select: CSSProperties = { width: "100%", boxSizing: "border-box", minHeight: 34, borderRadius: 6, border: "1px solid rgba(16,24,40,.18)", padding: "0 8px", font: `400 14px ${FONT}`, color: "#1D2939", background: "#FFFFFF" };
  const [device, setDevice] = useState<Device>("auto");
  const [vars, setVars] = useState<Record<string, string>>({});
  /** A rule or a click may have changed them. */
  const readVars = () => setVars(Object.fromEntries(Object.entries(player.current?.variables() ?? {}).map(([name, value]) => [name, String(value)])));
  const current = model.screens.find((item) => item.id === screen);
  const width = (current ? inFormat(current, device).width : undefined) ?? 390;
  const phone = usePhone(width);
  useBarColour(model, screen, device, Boolean(phone));
  const twoFormats = model.screens.some((item) => item.alt);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen]);

  const onScreenChange = useCallback((id: string) => setScreen(id), []);

  const reset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    player.current?.reset();
    setConfirmReset(false);
    setOpen(false);
  };

  return (
    <div style={{ background: "#E4E7EC", display: "flex", justifyContent: "center", fontFamily: FONT, ...(phone ? { position: "fixed", inset: 0, overflow: "hidden", touchAction: "manipulation" } : { minHeight: "100vh" }) }}>
      <div style={phone ? { width: "100%" } : { width: "100%", maxWidth: Math.max(width, 390), alignSelf: "flex-start", margin: width < 900 ? "24px 0 72px" : 0,
        boxShadow: width < 900 ? "0 0 0 1px rgba(16,24,40,.06), 0 12px 40px rgba(16,24,40,.12)" : undefined }}>
        <ScaledFrame width={width} maxScale={phone ? 2 : 1}>
          <Player key={`${session.profile}`} ref={player} model={model} initialScreen={session.profile ? null : start} onScreenChange={onScreenChange} profile={session.profile} scenario={session.scenario} device={device} height={phone?.height} remember onEvent={explains ? onEvent : undefined} />
        </ScaledFrame>
      </div>

      {phone && !open && (
        <button type="button" aria-label="Options de l’essai" onClick={() => { readVars(); setOpen(true); }}
          style={{ position: "fixed", right: 0, top: "50%", zIndex: 10, width: 18, height: 64, marginTop: -32, padding: 0, border: 0, background: "transparent", display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
          <span style={{ width: 5, height: 44, marginRight: 2, borderRadius: 3, background: "rgba(102,112,133,.55)", boxShadow: "0 0 0 1px rgba(255,255,255,.5)" }} />
        </button>
      )}
      {phone && open && <div style={{ position: "fixed", inset: 0, zIndex: 9 }} onClick={() => { setOpen(false); setWhy(false); }} />}
      <div style={{ position: "fixed", right: 12, bottom: 12, visibility: phone && !open ? "hidden" : undefined, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, zIndex: 10 }}>
        {why && explains && <Why model={model} reactions={reactions} onChange={onAutomatic!} />}
        {open && !why && (
          <div style={{ background: "#FFFFFF", borderRadius: 10, padding: 8, boxShadow: "0 8px 30px rgba(16,24,40,.18)", maxHeight: "60vh", overflow: "auto", minWidth: 240 }}>
            {(model.profiles?.length ?? 0) > 0 && (
              <label style={{ display: "block", padding: "4px 8px 8px", font: `500 12px ${FONT}`, color: "#667085" }}>
                Profil
                <select style={select} value={session.profile ?? ""} onChange={(event) => setSession({ ...session, profile: event.target.value || null })}>
                  <option value="">Aucun</option>
                  {model.profiles!.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label style={{ display: "block", padding: "4px 8px 8px", font: `500 12px ${FONT}`, color: "#667085" }}>
              Situation
              <select style={select} value={session.scenario} onChange={(event) => setSession({ ...session, scenario: event.target.value as Scenario })}>
                {SCENARIOS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {twoFormats && (
              <label style={{ display: "block", padding: "4px 8px 8px", font: `500 12px ${FONT}`, color: "#667085" }}>
                Format
                <select style={select} value={device} onChange={(event) => setDevice(event.target.value as Device)}>
                  <option value="auto">Selon la fenêtre</option>
                  <option value="mobile">Mobile</option>
                  <option value="desktop">Desktop</option>
                </select>
              </label>
            )}
            {(model.variables ?? []).map((variable) => (
              <label key={variable.name} style={{ display: "block", padding: "4px 8px 8px", font: `500 12px ${FONT}`, color: "#667085" }}>
                {variable.label}
                {variable.type === "number" ? (
                  <input type="number" style={select} value={vars[variable.name] ?? String(variable.initial)} onChange={(event) => {
                    setVars({ ...vars, [variable.name]: event.target.value });
                    player.current?.setVariable(variable.name, Number(event.target.value));
                  }} />
                ) : (
                  <select style={select} value={vars[variable.name] ?? String(variable.initial)} onChange={(event) => {
                    setVars({ ...vars, [variable.name]: event.target.value });
                    player.current?.setVariable(variable.name, variable.type === "bool" ? event.target.value === "true" : event.target.value);
                  }}>
                    {variable.type === "bool" ? <><option value="true">oui</option><option value="false">non</option></> : variable.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                )}
              </label>
            ))}
            <div style={{ font: `600 12px ${FONT}`, color: "#667085", padding: "4px 8px", textTransform: "uppercase", letterSpacing: ".04em" }}>Aller à l’écran</div>
            {model.screens.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  player.current?.goTo(item.id);
                  setOpen(false);
                }}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "8px", border: 0, borderRadius: 6, cursor: "pointer",
                  background: item.id === screen ? "#EEF0FB" : "transparent", color: "#1D2939", font: `400 14px ${FONT}` }}
              >
                {item.name}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "calc(100vw - 24px)", gap: 8 }}>
          {/* The way out stays plain to see; the rest keeps out of the way of the prototype. */}
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, opacity: open || why || confirmReset ? 1 : 0.55 }}>
          {explains && (
            <button type="button" style={control} onClick={() => { setWhy(!why); if (!phone) setOpen(false); }} aria-expanded={why}>
              Pourquoi ?
            </button>
          )}
          <button type="button" style={control} onClick={() => { readVars(); setWhy(false); setOpen(!(open && (phone || !why))); }} aria-expanded={open && !why}>
            {phone ? "Fermer" : "Options de l’essai"}
          </button>
          {phone && document.fullscreenEnabled && (
            <button type="button" style={control} onClick={() => {
              void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined);
              setOpen(false);
            }}>
              Plein écran
            </button>
          )}
          <button type="button" style={{ ...control, ...(confirmReset ? { background: "#B42318", color: "#FFFFFF", borderColor: "#B42318" } : {}) }} onClick={reset}>
            {confirmReset ? (phone ? "Confirmer" : "Confirmer la réinitialisation") : "Réinitialiser"}
          </button>
          </div>
          {onExit && (
            <button type="button" style={{ ...control, background: "#1D2939", borderColor: "#FFFFFF", color: "#FFFFFF", fontWeight: 600 }} onClick={onExit}>
              Quitter
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Ce qui vient de réagir tout seul, et pourquoi, avec de quoi le désactiver. */
function Why({ model, reactions, onChange }: { model: Model; reactions: Reaction[]; onChange: (screen: string, ids: string[], on: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const rows = reactions.flatMap((reaction) => {
    const known = model.screens.find((screen) => screen.id === reaction.screen)?.automatic ?? [];
    const items = reaction.ids.map((id) => known.find((item) => item.id === id)).filter((item): item is AutomaticItem => Boolean(item));
    return items.length ? [{ reaction, items }] : [];
  });
  return (
    <div role="region" aria-label="Pourquoi ?" style={{ width: 320, maxWidth: "calc(100vw - 24px)", boxSizing: "border-box", background: "#FFFFFF", borderRadius: 10, padding: 14, boxShadow: "0 8px 30px rgba(16,24,40,.18)", maxHeight: "60vh", overflow: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ font: `600 14px ${FONT}`, color: "#1D2939" }}>{rows.length ? "Ce qui vient de réagir tout seul" : "Rien n’a encore réagi tout seul"}</div>
      {rows.map(({ reaction, items }) => {
        const held = items.find((item) => item.held)?.held;
        return (
          <label key={`${reaction.screen}:${reaction.ids[0]}`} style={{ display: "flex", alignItems: "flex-start", gap: 8, font: `400 14px/1.4 ${FONT}`, color: "#1D2939", cursor: held ? undefined : "pointer" }}>
            <input type="checkbox" style={{ marginTop: 3 }} checked={items.some((item) => item.on)} disabled={busy || Boolean(held)}
              onChange={(event) => {
                setBusy(true);
                void onChange(reaction.screen, items.map((item) => item.id), event.target.checked).finally(() => setBusy(false));
              }} />
            <span>
              {items[0].label}
              <span style={{ display: "block", font: `400 13px/1.4 ${FONT}`, color: "#667085" }}>{held ?? items[0].why}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
