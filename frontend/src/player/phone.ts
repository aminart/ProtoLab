/** Le prototype ouvert sur un téléphone : il en remplit l'écran, comme une app. */
import { useEffect, useState } from "react";
import { inFormat } from "./Player";
import type { Device, Model } from "./types";

/** Null anywhere but on a phone held upright, showing a phone mockup. Otherwise the height left for the mockup, in its own px. */
export function usePhone(width: number, taken = 0): { height: number } | null {
  const read = () => {
    const page = document.documentElement;
    return window.matchMedia("(pointer: coarse)").matches && page.clientWidth <= 500 && window.screen.height > window.screen.width ? [page.clientWidth, page.clientHeight] : null;
  };
  const [size, setSize] = useState(read);
  const phone = Boolean(size) && width <= 500;

  useEffect(() => {
    const update = () => setSize((before) => {
      const next = read();
      return before?.join() === next?.join() ? before : next;
    });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Only the screen of the mockup scrolls, never the page; and iOS does not zoom in on a small field.
  useEffect(() => {
    if (!phone) return;
    const page = document.documentElement.style;
    const before = [page.overflow, page.overscrollBehavior, page.height];
    [page.overflow, page.overscrollBehavior, page.height] = ["hidden", "none", "100%"];
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const content = viewport?.content ?? "";
    if (viewport && /iP(hone|od)/.test(navigator.userAgent)) viewport.content = `${content}, maximum-scale=1`;
    return () => {
      [page.overflow, page.overscrollBehavior, page.height] = before;
      if (viewport) viewport.content = content;
    };
  }, [phone]);

  return phone && size ? { height: ((size[1] - taken) * width) / size[0] } : null;
}

/** The bar of the browser takes the colour of the screen. */
export function useBarColour(model: Model, screen: string, device: Device, on: boolean) {
  const shown = model.screens.find((item) => item.id === screen);
  const colour = on && shown ? String(inFormat(shown, device).root?.style.backgroundColor ?? "") : "";
  useEffect(() => {
    if (!colour) return;
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = colour;
    document.head.append(meta);
    return () => meta.remove();
  }, [colour]);
}
