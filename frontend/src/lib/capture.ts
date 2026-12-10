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

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Rendu Figma illisible."));
    image.src = url;
  });

/**
 * Écart entre le rendu Figma d'un écran et le prototype : part des pixels qui diffèrent nettement,
 * et une image où ces pixels sont en rouge.
 */
export async function compareWithReference(element: HTMLElement, referenceUrl: string): Promise<{ percent: number; highlight: string }> {
  const { toCanvas } = await import("html-to-image");
  const reference = await loadImage(referenceUrl);
  const fullWidth = reference.naturalWidth;
  const ratio = fullWidth / Math.max(element.offsetWidth, 1);
  const rendered = await toCanvas(element, { pixelRatio: ratio, backgroundColor: "#FFFFFF", skipFonts: true });
  const fullHeight = Math.min(reference.naturalHeight, rendered.height);
  // Compared at half size, smoothed: the anti-aliasing of the texts is not counted as a difference.
  const width = Math.max(1, Math.round(fullWidth / 2));
  const height = Math.max(1, Math.round(fullHeight / 2));
  const read = (source: CanvasImageSource) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.filter = "blur(0.6px)";
    context.drawImage(source, 0, 0, fullWidth, fullHeight, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  };
  const a = read(reference);
  const b = read(rendered);
  const out = new ImageData(width, height);
  let different = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const delta = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (delta > 56) {
      different++;
      out.data.set([229, 32, 32, 200], i);
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(out, 0, 0);
  return { percent: (different / (width * height)) * 100, highlight: canvas.toDataURL("image/png") };
}
