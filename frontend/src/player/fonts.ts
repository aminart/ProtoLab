/** Les polices de la maquette : celles que le modèle apporte sont chargées, les absentes repérées. */
import { useEffect } from "react";
import type { Model } from "./types";

const loaded = new Map<string, Promise<unknown>>();

/** Loads the fonts of the model, once each for the page. */
export function loadFonts(model: Model): Promise<unknown> {
  if (typeof FontFace === "undefined") return Promise.resolve();
  return Promise.all((model.fonts ?? []).map((font) => {
    const key = `${font.family}|${font.weight}|${font.style}|${font.url}`;
    let loading = loaded.get(key);
    if (!loading) {
      const face = new FontFace(font.family, `url(${JSON.stringify(font.url)})`, { weight: font.weight, style: font.style });
      document.fonts.add(face);
      loading = face.load().catch(() => document.fonts.delete(face));
      loaded.set(key, loading);
    }
    return loading;
  }));
}

export function useFonts(model: Model): void {
  useEffect(() => void loadFonts(model), [model]);
}

/** The families the mockup asks for that neither the project, the app nor the computer has. */
export function missingFonts(model: Model): string[] {
  const provided = new Set((model.fonts ?? []).map((font) => font.family));
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return [];
  const width = (font: string) => {
    context.font = `72px ${font}`;
    return context.measureText("mmmmmwwwiiill Réglage 0123").width;
  };
  return (model.font_families ?? []).filter((family) => {
    if (provided.has(family) || /^roboto$/i.test(family)) return false;
    const name = JSON.stringify(family);
    return width(`${name}, monospace`) === width("monospace") && width(`${name}, serif`) === width("serif");
  });
}
