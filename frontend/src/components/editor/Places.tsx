import type { Place } from "./kept";

/** Screens to go to, by their name: « Vient de Horaires (2 éléments) ». */
export function Places({ label, places, counted, onOpen }: { label: string; places: Place[]; counted?: boolean; onOpen: (screen: string, node: string) => void }) {
  if (!places.length) return null;
  return (
    <p className="text-[13px] leading-normal text-ink-muted">
      {label}{" "}
      {places.map((place, index) => (
        <span key={place.screen}>
          {index > 0 && ", "}
          <button type="button" className="text-left font-medium text-accent hover:underline" onClick={() => onOpen(place.screen, place.node)}>{place.name}</button>
          {counted && place.count > 1 && ` (${place.count} éléments)`}
        </span>
      ))}
    </p>
  );
}
