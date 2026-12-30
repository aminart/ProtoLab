/** Écran prévu (flow, arborescence) mais absent de la maquette : version simple, aux couleurs du design system. */
import type { CSSProperties } from "react";
import type { Model, Screen } from "./types";

export function DeducedScreen({ screen, model, onGo, onBack, canGoBack }: { screen: Screen; model: Model; onGo: (id: string) => void; onBack: () => void; canGoBack: boolean }) {
  const theme = model.theme;
  const names = new Map(model.screens.map((item) => [item.id, item.name]));
  const button: CSSProperties = {
    minHeight: 44, padding: "0 18px", borderRadius: 8, border: 0, background: theme.primary, color: "#FFFFFF",
    font: `600 15px ${theme.font}`, cursor: "pointer", textAlign: "left",
  };
  const textLink: CSSProperties = { border: 0, background: "transparent", color: theme.primary, padding: "4px 0", font: `500 14px ${theme.font}`, cursor: "pointer" };
  const main = screen.links.filter((link) => link.source !== "global");
  const globals = screen.links.filter((link) => link.source === "global");
  const status = { existing: "Écran existant, sans maquette", new: "Écran à faire", redo: "Écran à refaire" }[screen.status ?? "new"] ?? "Écran sans maquette";
  return (
    <div style={{ width: screen.width, minHeight: screen.height, background: theme.background, color: theme.text, fontFamily: theme.font, padding: 32, display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ alignSelf: "flex-start", fontSize: 12, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 999, background: "rgba(16,24,40,.06)", color: "#475467" }}>
          {screen.status ? status : "Écran sans maquette"}
        </span>
        <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.2 }}>{screen.name}</h1>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: "#475467", whiteSpace: "pre-line" }}>
          {screen.note || "Cet écran est prévu par le parcours ; sa maquette reste à faire."}
        </p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 420 }}>
        {main.map((link, index) => (
          <button key={index} type="button" style={button} onClick={() => onGo(link.target)}>
            {link.label || names.get(link.target) || link.target}
            {link.conditions.length > 0 && (
              <span style={{ display: "block", fontWeight: 400, fontSize: 13, opacity: 0.85 }}>
                si {link.conditions.map((c) => `${c.decision} ${c.answer}`).join(", ")}
              </span>
            )}
          </button>
        ))}
        {canGoBack && (
          <button type="button" onClick={onBack} style={{ ...button, background: "transparent", color: theme.primary, padding: 0 }}>
            ← Retour
          </button>
        )}
      </div>
      {globals.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", marginTop: "auto", paddingTop: 16, borderTop: "1px solid rgba(16,24,40,.08)" }}>
          {globals.map((link, index) => (
            <button key={index} type="button" style={textLink} onClick={() => onGo(link.target)}>
              {link.label || names.get(link.target)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
