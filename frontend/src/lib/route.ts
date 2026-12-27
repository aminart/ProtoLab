/**
 * L'adresse de ce qui est affiché, dans le « # » de la page : le bouton Retour du navigateur revient à
 * l'endroit précédent, recharger rouvre le même, et l'adresse se garde en favori.
 *
 *   #/projets · #/design-system · #/parametres
 *   #/projet/<id>/prototype/<vue>/<écran>
 *   #/projet/<id>/tests/<test>/<étape>/<séance>
 *   #/projet/<id>/essai/<version>          le prototype en plein écran
 */
import { useCallback, useSyncExternalStore } from "react";
import type { Page } from "./types";

export type ViewId = "screens" | "tree" | "components" | "data";
export type TestStep = "prepare" | "sessions" | "synthesis";
export interface Route {
  page: Page | "play";
  project?: string | null;
  view?: ViewId | null;
  screen?: string | null;
  test?: string | null;
  step?: TestStep | null;
  session?: string | null;
  version?: string | null;
}

const PAGES: [Page, string][] = [["projects", "projets"], ["libraries", "design-system"], ["settings", "parametres"]];
const VIEWS: [ViewId, string][] = [["screens", "ecrans"], ["tree", "arbre"], ["components", "composants"], ["data", "donnees"]];
const STEPS: [TestStep, string][] = [["prepare", "preparer"], ["sessions", "seances"], ["synthesis", "synthese"]];

const read = <T,>(pairs: [T, string][], word: string | undefined): T | null => pairs.find(([, name]) => name === word)?.[0] ?? null;
const write = <T,>(pairs: [T, string][], value: T | null | undefined): string | null => pairs.find(([id]) => id === value)?.[1] ?? null;

/** What an address shows; null when it says nothing (first opening, unknown address). */
export function parseRoute(hash: string): Route | null {
  let parts: string[];
  try {
    parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const page = read(PAGES, parts[0]);
  if (page) return { page };
  if (parts[0] !== "projet" || !/^[a-z0-9_-]{1,64}$/.test(parts[1] ?? "")) return null;
  const [, project, area, first, second, third] = parts;
  if (area === "tests") return { page: "tests", project, test: first ?? null, step: read(STEPS, second), session: third ?? null };
  if (area === "essai") return { page: "play", project, version: first ?? null };
  return { page: "editor", project, view: read(VIEWS, first), screen: second ?? null };
}

export function formatRoute(route: Route): string {
  const alone = write(PAGES, route.page as Page);
  if (alone || !route.project) return `#/${alone ?? "projets"}`;
  const parts = route.page === "tests" ? ["tests", route.test, route.test && (write(STEPS, route.step) ?? "preparer"), route.session]
    : route.page === "play" ? ["essai", route.version]
      : ["prototype", write(VIEWS, route.view) ?? "ecrans", (route.view ?? "screens") === "screens" && route.screen];
  const kept: string[] = [];
  for (const part of parts) {
    if (!part) break;
    kept.push(encodeURIComponent(part));
  }
  return `#/projet/${route.project}/${kept.join("/")}`;
}

const CHANGED = "protolab:route";
let pushed = 0;

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener("hashchange", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener("hashchange", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

/** Shows another place. « replace »: without a step for the Back button (a correction, a default). */
export function navigate(route: Route, replace = false): void {
  const hash = formatRoute(route);
  if (hash === window.location.hash) return;
  if (!replace) pushed++;
  window.history[replace ? "replaceState" : "pushState"](null, "", window.location.pathname + hash);
  window.dispatchEvent(new Event(CHANGED));
}

/** Changes a part of the current address. */
export function updateRoute(change: Partial<Route>, replace = false): void {
  navigate({ ...(parseRoute(window.location.hash) ?? { page: "projects" }), ...change }, replace);
}

/** Back to where one came from, or to `otherwise` when the address was opened directly. */
export function leave(otherwise: Route): void {
  if (pushed) window.history.back();
  else navigate(otherwise, true);
}

export function useRoute(): Route | null {
  const hash = useSyncExternalStore(subscribe, useCallback(() => window.location.hash, []));
  return parseRoute(hash);
}
