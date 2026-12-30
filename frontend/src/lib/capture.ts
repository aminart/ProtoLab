/** Captures d'écran envoyées à un modèle qui lit les images (option « vision »). Tout reste local. */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { toJpeg } from "html-to-image";
import { Player } from "../player/Player";
import { loadFonts } from "../player/fonts";
import type { Model, Screen } from "../player/types";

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

/** Draws a screen out of sight, for the time of « use ». */
async function offscreen<T>(model: Model, screen: Screen, mode: "test" | "edit", use: (element: HTMLElement) => Promise<T>): Promise<T> {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "fixed", left: "-20000px", top: "0", pointerEvents: "none", width: `${screen.width}px` });
  document.body.appendChild(box);
  const root = createRoot(box);
  try {
    root.render(createElement(Player, { model, initialScreen: screen.id, mode, asDrawn: true }));
    await nextFrame();
    await nextFrame();
    await new Promise((resolve) => setTimeout(resolve, 60));
    const element = box.querySelector<HTMLElement>(".pl-root");
    if (!element) throw new Error("Cet écran n’a pas pu être dessiné.");
    return await use(element);
  } finally {
    root.unmount();
    box.remove();
  }
}

/** Captures de plusieurs écrans du modèle, rendus un par un hors de la vue. */
export async function captureScreens(model: Model, screenIds: string[]): Promise<Record<string, string>> {
  const images: Record<string, string> = {};
  for (const id of screenIds) {
    const screen = model.screens.find((item) => item.id === id);
    const image = screen && await offscreen(model, screen, "test", captureElement).catch(() => null);
    if (image) images[id] = image;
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

/** The fonts of the mockup, written out for the capture: an image drawn apart from the page does not see those of the page. */
const embedded = new Map<string, Promise<string>>();
async function fontCss(model: Model): Promise<string> {
  const faces = await Promise.all((model.fonts ?? []).map((font) => {
    const key = `${font.family}|${font.weight}|${font.style}|${font.url}`;
    let face = embedded.get(key);
    if (!face) {
      face = fetch(font.url).then((answer) => (answer.ok ? answer.blob() : Promise.reject(new Error("police")))).then((blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(`@font-face{font-family:${JSON.stringify(font.family)};font-weight:${font.weight};font-style:${font.style};src:url(${reader.result as string})}`);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      })).catch(() => {
        embedded.delete(key);
        return "";
      });
      embedded.set(key, face);
    }
    return face;
  }));
  return faces.join("\n");
}

export interface Gap {
  /** The layer where it differs, and its share of all that differs in the screen. */
  id: string;
  share: number;
}
export interface Comparison {
  percent: number;
  highlight: string;
  /** The screen as ProtoLab draws it. */
  render: string;
  /** Where it differs, the largest first. */
  gaps: Gap[];
  /** Heights of the screen in Figma and in ProtoLab, when they are not the same. */
  heights: [number, number] | null;
}

/** Each pixel that differs goes to the smallest layer around it. */
function gapsOf(element: HTMLElement, off: Uint8Array, width: number, height: number, total: number): Gap[] {
  if (!total) return [];
  const frame = element.getBoundingClientRect();
  const scale = width / Math.max(frame.width, 1);
  const layers = [...element.querySelectorAll<HTMLElement>("[data-pl-id]")].map((item) => {
    const box = item.getBoundingClientRect();
    return {
      id: item.dataset.plId!,
      left: Math.max(0, Math.floor((box.left - frame.left) * scale) - 1), right: Math.min(width, Math.ceil((box.right - frame.left) * scale) + 1),
      top: Math.max(0, Math.floor((box.top - frame.top) * scale) - 1), bottom: Math.min(height, Math.ceil((box.bottom - frame.top) * scale) + 1),
    };
  }).filter((box) => box.right > box.left && box.bottom > box.top)
    .sort((a, b) => (a.right - a.left) * (a.bottom - a.top) - (b.right - b.left) * (b.bottom - b.top));
  const left = off.slice();
  const counts = new Map<string, number>();
  for (const box of layers) {
    let count = 0;
    for (let y = box.top; y < box.bottom; y++) {
      for (let x = box.left; x < box.right; x++) {
        const at = y * width + x;
        if (left[at]) {
          left[at] = 0;
          count++;
        }
      }
    }
    if (count) counts.set(box.id, (counts.get(box.id) ?? 0) + count);
  }
  return [...counts].map(([id, count]) => ({ id, share: count / total })).sort((a, b) => b.share - a.share);
}

/**
 * Écart entre le rendu Figma d'un écran et le prototype : part des pixels qui diffèrent nettement,
 * une image où ces pixels sont en rouge, et les calques concernés.
 */
export async function compareWithReference(element: HTMLElement, referenceUrl: string, model: Model): Promise<Comparison> {
  const { toCanvas } = await import("html-to-image");
  const [reference, fontEmbedCSS] = await Promise.all([loadImage(referenceUrl), fontCss(model)]);
  const fullWidth = reference.naturalWidth;
  const ratio = fullWidth / Math.max(element.offsetWidth, 1);
  // The colour of the hints in the fields is not carried by the capture either: written out too.
  const inputs = [...element.querySelectorAll<HTMLElement>("input, textarea")];
  const hints = inputs.map((input, index) => {
    input.dataset.hint = String(index);
    const colour = getComputedStyle(input, "::placeholder").color;
    return `[data-hint="${index}"]::placeholder{color:${colour};-webkit-text-fill-color:${colour};opacity:1}`;
  });
  const css = [fontEmbedCSS, ...hints].filter(Boolean).join("\n");
  const rendered = await toCanvas(element, { pixelRatio: ratio, backgroundColor: "#FFFFFF", ...(css ? { fontEmbedCSS: css } : { skipFonts: true }) })
    .finally(() => inputs.forEach((input) => delete input.dataset.hint));
  const fullHeight = Math.min(reference.naturalHeight, rendered.height);
  const drawn: [number, number] = [Math.round(reference.naturalHeight / ratio), Math.round(rendered.height / ratio)];
  // Compared at the size of the screen, smoothed: the anti-aliasing of the texts is not counted as a difference.
  const width = Math.max(1, Math.round(fullWidth / Math.max(ratio, 1)));
  const height = Math.max(1, Math.round(fullHeight / Math.max(ratio, 1)));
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
  const off = new Uint8Array(width * height);
  let different = 0;
  /** Not found within one pixel in the other image: a text shifted by less than that is no difference. */
  const apart = (from: Uint8ClampedArray, other: Uint8ClampedArray, i: number) => {
    const x = (i / 4) % width;
    const y = (i / 4 - x) / width;
    for (let channel = 0; channel < 3; channel++) {
      let low = 255;
      let high = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
          const value = other[(v * width + u) * 4 + channel];
          if (value < low) low = value;
          if (value > high) high = value;
        }
      }
      const value = from[i + channel];
      if (value < low - 40 || value > high + 40) return true;
    }
    return false;
  };
  for (let i = 0; i < a.data.length; i += 4) {
    const delta = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (delta > 40 && (apart(a.data, b.data, i) || apart(b.data, a.data, i))) {
      different++;
      off[i / 4] = 1;
      out.data.set([229, 32, 32, 200], i);
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(out, 0, 0);
  const small = document.createElement("canvas");
  small.width = Math.min(rendered.width, 720);
  small.height = Math.round((rendered.height * small.width) / rendered.width);
  small.getContext("2d")!.drawImage(rendered, 0, 0, small.width, small.height);
  return {
    render: small.toDataURL("image/jpeg", 0.85),
    percent: (different / (width * height)) * 100,
    highlight: canvas.toDataURL("image/png"),
    gaps: gapsOf(element, off, width, height, different),
    heights: Math.abs(drawn[0] - drawn[1]) > 2 ? drawn : null,
  };
}

/** Compares one screen, drawn out of sight as in the editor. */
export async function compareScreen(model: Model, screen: Screen): Promise<Comparison> {
  await loadFonts(model);
  return offscreen(model, screen, "edit", async (element) => {
    const pictures = Object.values(model.images ?? {}).filter((url) => element.innerHTML.includes(url));
    await Promise.all(pictures.map((url) => loadImage(url).catch(() => null)));
    return compareWithReference(element, screen.reference!, model);
  });
}
