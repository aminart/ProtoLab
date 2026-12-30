/**
 * Le prototype envoyé pour avis, en un fichier : on l'essaie, on touche un endroit pour le commenter,
 * puis on télécharge ses commentaires pour les renvoyer. Rien ne part tout seul : ils restent dans ce
 * navigateur jusqu'au téléchargement. Styles en ligne uniquement, comme TestShell.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Player, ScaledFrame, inFormat, type PlayerHandle } from "./Player";
import { fold } from "./query";
import { useBarColour, usePhone } from "./phone";
import type { Model } from "./types";

/** What the file is made with (backend/prototype_api.py, export_review). */
export interface ReviewSetup {
  project: string;
  /** One per file made. */
  copy: string;
}
interface Comment { id: string; screen: string; x: number; y: number; text: string }
interface Kept { run: string; author: string; comments: Comment[]; /** Those of the last file downloaded. */ sent: string }

const FONT = "Roboto, system-ui, -apple-system, 'Segoe UI', sans-serif";
const INK = "#101828";
const MUTED = "#475467";
const BLUE = "#0A1A8F";
const button: CSSProperties = { minHeight: 40, padding: "0 14px", borderRadius: 8, border: 0, background: BLUE, color: "#FFFFFF", font: `500 14px ${FONT}`, cursor: "pointer" };
const quiet: CSSProperties = { ...button, background: "transparent", color: MUTED };
const sheet: CSSProperties = { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, boxShadow: "0 8px 24px rgba(16,24,40,.18)" };
const field: CSSProperties = { boxSizing: "border-box", width: "100%", border: "1px solid #98A2B3", borderRadius: 8, padding: 10, font: `400 16px ${FONT}`, color: INK, background: "#FFFFFF" };
const BAR = 52;
const PIN = 28;

const code = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

function read(place: string): Kept {
  try {
    const kept = JSON.parse(window.localStorage.getItem(place) ?? "null") as Kept | null;
    if (kept && typeof kept.run === "string" && Array.isArray(kept.comments)) return kept;
  } catch {
    // Private window: nothing was kept.
  }
  return { run: code(), author: "", comments: [], sent: "" };
}

export function ReviewShell({ model, setup }: { model: Model; setup: ReviewSetup }) {
  const place = `protolab-review:${setup.copy}`;
  const player = useRef<PlayerHandle>(null);
  const [kept, setKept] = useState(() => read(place));
  const [screen, setScreen] = useState(model.start ?? model.screens[0]?.id ?? "");
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<Comment | null>(null);
  const [listed, setListed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const { comments } = kept;

  useEffect(() => {
    try {
      window.localStorage.setItem(place, JSON.stringify(kept));
    } catch {
      // Private window, or no room: the comments last as long as the page.
    }
  }, [place, kept]);

  const current = model.screens.find((item) => item.id === screen);
  const width = (current ? inFormat(current, "auto").width : undefined) ?? 390;
  const phone = usePhone(width, BAR);
  useBarColour(model, screen, "auto", Boolean(phone));
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen]);
  const onScreenChange = useCallback((id: string) => setScreen(id), []);
  const nameOf = (id: string) => model.screens.find((item) => item.id === id)?.name ?? id;
  const waiting = JSON.stringify([kept.author, comments]) !== kept.sent && comments.length > 0;

  useEffect(() => {
    if (!waiting) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [waiting]);
  useEffect(() => {
    if (!picking) return;
    const stop = (event: KeyboardEvent) => { if (event.key === "Escape") setPicking(false); };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [picking]);

  const save = (author: string, text: string) => {
    if (!draft) return;
    const said = { ...draft, text };
    setKept({ ...kept, author, comments: comments.some((item) => item.id === said.id) ? comments.map((item) => (item.id === said.id ? said : item)) : [...comments, said] });
    setDraft(null);
    setSaved(null);
  };
  const remove = (id: string) => {
    setKept({ ...kept, comments: comments.filter((item) => item.id !== id) });
    setDraft(null);
    setSaved(null);
  };
  const download = () => {
    const name = `commentaires-${fold(kept.author.normalize("NFC")).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || kept.run.slice(0, 6)}.json`;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ format: "protolab-commentaires", project: setup.project, run: kept.run, author: kept.author,
      comments: comments.map((item) => ({ ...item, screen_name: nameOf(item.screen) })) })], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    setKept({ ...kept, sent: JSON.stringify([kept.author, comments]) });
    setSaved(name);
  };

  return (
    <div style={{ display: "flex", justifyContent: "center", background: "#E4E7EC", fontFamily: FONT, ...(phone ? { position: "fixed", inset: 0, overflow: "hidden", touchAction: "manipulation" } : { minHeight: "100vh" }) }}>
      <div style={phone ? { width: "100%", marginTop: BAR } : { width: "100%", alignSelf: "flex-start", maxWidth: Math.max(width, 390), margin: width < 900 ? "24px 0 96px" : "0 0 72px" }}>
        <ScaledFrame width={width} maxScale={phone ? 2 : 1}>
          <Player ref={player} model={model} onScreenChange={onScreenChange} height={phone?.height} />
        </ScaledFrame>
      </div>
      {picking && (
        <div data-review-layer style={{ position: "fixed", inset: 0, zIndex: 11, cursor: "crosshair" }} onClick={(event) => {
          const at = player.current?.pointAt(event.clientX, event.clientY);
          if (!at) return;
          setPicking(false);
          setDraft({ id: code(), text: "", ...at });
        }} />
      )}
      <Pins player={player} comments={draft && !comments.some((item) => item.id === draft.id) ? [...comments, draft] : comments} chosen={draft?.id ?? null} onOpen={(item) => { setPicking(false); setListed(false); setDraft(item); }} />

      <div style={{ position: "fixed", left: 0, right: 0, zIndex: 12, display: "flex", alignItems: "center", gap: 8, pointerEvents: "none", ...(phone ? { top: 0, flexDirection: "column-reverse" } : { bottom: 0, flexDirection: "column", padding: 12 }) }}>
        {draft && <Writing key={draft.id} comment={draft} author={kept.author} known={comments.some((item) => item.id === draft.id)} onSave={save} onRemove={() => remove(draft.id)} onCancel={() => setDraft(null)} />}
        {listed && !draft && (
          <div style={{ ...sheet, ...panel, maxHeight: "60vh", overflowY: "auto" }}>
            {comments.map((item, index) => (
              <button key={item.id} type="button" style={{ ...quiet, display: "flex", gap: 10, width: "100%", padding: "8px 0", textAlign: "left", color: INK, whiteSpace: "normal" }}
                onClick={() => { player.current?.goTo(item.screen); setListed(false); setDraft(item); }}>
                <Dot number={index + 1} />
                <span style={{ minWidth: 0 }}><span style={{ display: "block", color: MUTED, fontSize: 13 }}>{nameOf(item.screen)}</span>{item.text}</span>
              </button>
            ))}
            <button type="button" style={{ ...button, alignSelf: "flex-start" }} onClick={download}>Télécharger mes commentaires</button>
            <p role="status" style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: saved ? INK : MUTED }}>{saved
              ? <>Le fichier <b>{saved}</b> est dans vos téléchargements. Envoyez-le à la personne qui vous a envoyé ce prototype.</>
              : "Envoyez ensuite ce fichier à la personne qui vous a envoyé ce prototype."}</p>
          </div>
        )}
        <div style={{ ...sheet, pointerEvents: "auto", display: "flex", alignItems: "center", justifyContent: "center", ...(phone ? { boxSizing: "border-box", width: "100%", height: BAR, border: 0, borderBottom: "1px solid #E4E7EC", borderRadius: 0, boxShadow: "none" } : { gap: 4, padding: 6 }) }}>
          {picking ? (
            <>
              <span role="status" style={{ padding: "0 10px", font: `500 14px ${FONT}`, color: INK }}>Touchez l’endroit à commenter</span>
              <button type="button" style={quiet} onClick={() => setPicking(false)}>Annuler</button>
            </>
          ) : (
            <>
              <button type="button" style={quiet} onClick={() => { player.current?.reset(); setDraft(null); setListed(false); }}>Revenir au début</button>
              {comments.length > 0 && <button type="button" style={quiet} aria-expanded={listed} onClick={() => { setDraft(null); setListed(!listed); }}>{waiting ? `Envoyer (${comments.length})` : `Mes avis (${comments.length})`}</button>}
              <button type="button" style={button} onClick={() => { setDraft(null); setListed(false); setPicking(true); }}>Commenter</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const panel: CSSProperties = { boxSizing: "border-box", pointerEvents: "auto", width: "min(440px, calc(100vw - 24px))", padding: 16, display: "flex", flexDirection: "column", gap: 10 };

function Dot({ number, chosen = false }: { number: number; chosen?: boolean }) {
  return <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", width: PIN, height: PIN, boxSizing: "border-box", borderRadius: "50% 50% 50% 4px", border: "2px solid #FFFFFF", background: chosen ? "#1D2939" : BLUE, color: "#FFFFFF", font: `600 13px ${FONT}`, boxShadow: "0 1px 4px rgba(16,24,40,.35)" }}>{number}</span>;
}

/** The marks, that follow the screen as it scrolls. */
function Pins({ player, comments, chosen, onOpen }: { player: React.RefObject<PlayerHandle>; comments: Comment[]; chosen: string | null; onOpen: (comment: Comment) => void }) {
  const marks = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      const boxes = new Map<string, DOMRect | null>();
      for (const item of comments) {
        const mark = marks.current.get(item.id);
        if (!mark) continue;
        if (!boxes.has(item.screen)) boxes.set(item.screen, player.current?.boxOf(item.screen) ?? null);
        const box = boxes.get(item.screen);
        mark.style.visibility = box ? "visible" : "hidden";
        if (box) mark.style.transform = `translate(${box.left + item.x * box.width}px, ${box.top + item.y * box.height - PIN}px)`;
      }
      frame = window.requestAnimationFrame(follow);
    };
    if (comments.length) follow();
    return () => window.cancelAnimationFrame(frame);
  }, [player, comments]);
  return (
    <>
      {comments.map((item, index) => (
        <button key={item.id} type="button" ref={(element) => { if (element) marks.current.set(item.id, element); else marks.current.delete(item.id); }} aria-label={`Commentaire ${index + 1}`} title={item.text || undefined}
          style={{ position: "fixed", left: 0, top: 0, zIndex: 10, visibility: "hidden", padding: 0, border: 0, background: "transparent", cursor: "pointer" }} onClick={() => onOpen(item)}>
          <Dot number={index + 1} chosen={item.id === chosen} />
        </button>
      ))}
    </>
  );
}

function Writing({ comment, author, known, onSave, onRemove, onCancel }: { comment: Comment; author: string; known: boolean; onSave: (author: string, text: string) => void; onRemove: () => void; onCancel: () => void }) {
  const [text, setText] = useState(comment.text);
  const [name, setName] = useState(author);
  return (
    <form style={{ ...sheet, ...panel }} onSubmit={(event) => { event.preventDefault(); if (text.trim()) onSave(name.trim(), text.trim()); }} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}>
      <textarea autoFocus rows={3} maxLength={2000} aria-label="Votre commentaire" placeholder="Votre commentaire" value={text} style={{ ...field, resize: "vertical" }} onChange={(event) => setText(event.target.value)} />
      {!author && <input aria-label="Votre nom" placeholder="Votre nom" autoComplete="name" maxLength={60} value={name} style={field} onChange={(event) => setName(event.target.value)} />}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
        {known && <button type="button" style={{ ...quiet, marginRight: "auto", color: "#B42318" }} onClick={onRemove}>Supprimer</button>}
        <button type="button" style={quiet} onClick={onCancel}>Annuler</button>
        <button type="submit" style={{ ...button, opacity: text.trim() ? 1 : 0.5 }} disabled={!text.trim()}>Enregistrer</button>
      </div>
    </form>
  );
}
