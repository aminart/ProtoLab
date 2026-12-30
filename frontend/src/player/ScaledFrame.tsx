/**
 * Met l'écran à l'échelle de la place disponible : « width » réduit un écran trop large (jamais
 * d'agrandissement), « none » le laisse à 100 %.
 */
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

export function ScaledFrame({ width, children, fit = "width", maxScale = 1 }: { width: number; children: ReactNode; fit?: "width" | "none"; maxScale?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const update = () => {
      const room = outer.current?.clientWidth ?? width;
      const next = fit === "none" ? 1 : Math.min(maxScale, room / Math.max(width, 1));
      setAvailable(room);
      setScale(next);
      setHeight((inner.current?.scrollHeight ?? 0) * next);
    };
    update();
    const observer = new ResizeObserver(update);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [width, fit, maxScale]);

  return (
    <div ref={outer} style={{ width: "100%", height, overflow: "hidden" }}>
      <div
        ref={inner}
        style={{ width, transform: `scale(${scale})`, transformOrigin: "top left", marginLeft: Math.max(0, (available - width * scale) / 2) }}
      >
        {children}
      </div>
    </div>
  );
}
