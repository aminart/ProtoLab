/** Captures d'écran envoyées à un modèle qui lit les images (option « vision »). Tout reste local. */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { toJpeg } from "html-to-image";
import { Player } from "../player/Player";
import type { Model } from "../player/types";

const MAX_WIDTH = 1024;
const MAX_HEIGHT = 2400;

/** JPEG d'un élément rendu, réduit à 1024 px de large au plus. Null si la capture échoue. */
export async function captureElement(element: HTMLElement): Promise<string | null> {
  const width = element.offsetWidth || 1;
  const height = Math.min(element.scrollHeight || element.offsetHeight || 1, MAX_HEIGHT);
  try {
    return await toJpeg(element, {
      quality: 0.8,
      pixelRatio: Math.min(1.5, MAX_WIDTH / width),
      backgroundColor: "#FFFFFF",
      height,
      skipFonts: true,
      cacheBust: false,
    });
  } catch {
    return null;
  }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

/** Captures de plusieurs écrans du modèle, rendus un par un hors de la vue. */
export async function captureScreens(model: Model, screenIds: string[]): Promise<Record<string, string>> {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, { position: "fixed", left: "-20000px", top: "0", pointerEvents: "none" });
  document.body.appendChild(host);
  const images: Record<string, string> = {};
  try {
    for (const id of screenIds) {
      const screen = model.screens.find((item) => item.id === id);
      if (!screen) continue;
      const box = document.createElement("div");
      box.style.width = `${screen.width}px`;
      host.appendChild(box);
      const root = createRoot(box);
      root.render(createElement(Player, { model, initialScreen: id, mode: "test" }));
      await nextFrame();
      await nextFrame();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const element = box.querySelector<HTMLElement>(".pl-root");
      const image = element ? await captureElement(element) : null;
      if (image) images[id] = image;
      root.unmount();
      box.remove();
    }
  } finally {
    host.remove();
  }
  return images;
}
