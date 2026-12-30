import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import type { Model, PNode, Screen } from "../../player/types";
import { compareScreen, type Comparison } from "../../lib/capture";
import { plural } from "../../lib/files";
import { findNode } from "./describe";

type Result = Comparison | { error: string };
const failed = (result: Result | undefined): result is { error: string } => Boolean(result && "error" in result);

/** Kept while the model stays the same: coming back from a screen does not measure again. */
let kept: { model: Model; results: Record<string, Result> } | null = null;

export const gapTone = (percent: number) => (percent < 3 ? "chip-success" : percent < 10 ? "chip-warning" : "chip-danger");
export const gapText = (percent: number) => `${percent.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % d’écart`;

function textOf(node: PNode): string {
  return node.type === "text" ? node.text ?? node.spans?.map((span) => span.text).join("") ?? "" : "";
}

/** The label of the field a layer draws. */
function fieldOf(root: PNode | null | undefined, id: string): string | null {
  if (!root) return null;
  if (root.input && (root.id === id || root.input.box === id)) return root.input.label ? `Champ « ${root.input.label} »` : null;
  for (const child of root.children ?? []) {
    const found = fieldOf(child, id);
    if (found) return found;
  }
  return null;
}

/** What differs, in words: the layer, and why when it is known. */
function reasons(model: Model, screen: Screen, result: Comparison, absent: string[]): { id: string; label: string; why: string | null }[] {
  const lines: { id: string; label: string; why: string | null }[] = [];
  for (const gap of result.gaps) {
    if (lines.length === 3 || gap.share < 0.08) break;
    const node = findNode(screen.root, gap.id);
    if (!node) continue;
    const text = textOf(node).trim();
    const family = String(node.style.fontFamily ?? "").split(",")[0].replace(/["']/g, "").trim();
    const picture = typeof node.image === "object" ? node.image.ref : null;
    lines.push({
      id: node.id,
      label: gap.id === screen.root?.id ? "Fond de l’écran" : text ? `« ${text.length > 40 ? `${text.slice(0, 40)}…` : text} »` : fieldOf(screen.root, gap.id) ?? node.name,
      why: picture && !model.images?.[picture] ? "image absente du dossier importé" : absent.includes(family) ? `police ${family} absente` : null,
    });
  }
  return lines;
}

/** Tous les écrans à côté de leur image Figma, les plus différents d'abord. */
export function FidelityPanel({ model, absent, back, onOpen, onFiles }: {
  model: Model;
  /** Fonts found nowhere. */
  absent: string[];
  back: ReactNode;
  /** Opens the comparison of a screen, on a layer when one is given. */
  onOpen: (screen: string, highlight: string | null, node?: string) => void;
  /** Adds the images of the screens. */
  onFiles: (files: File[]) => Promise<void>;
}) {
  const drawn = useMemo(() => model.screens.filter((screen) => screen.root && !screen.free), [model]);
  const screens = useMemo(() => drawn.filter((screen) => screen.reference), [drawn]);
  const without = drawn.filter((screen) => !screen.reference);
  const [results, setResults] = useState<Record<string, Result>>(() => (kept?.model === model ? kept.results : {}));
  const [run, setRun] = useState(0);
  const again = useRef(false);

  useEffect(() => {
    let gone = false;
    const found: Record<string, Result> = kept?.model === model && !again.current ? { ...kept.results } : {};
    again.current = false;
    setResults(found);
    void (async () => {
      for (const screen of screens) {
        if (found[screen.id]) continue;
        const result = await compareScreen(model, screen).catch((error: Error) => ({ error: error.message }));
        if (gone) return;
        found[screen.id] = result;
        kept = { model, results: { ...found } };
        setResults(kept.results);
      }
    })();
    return () => {
      gone = true;
    };
  }, [model, screens, run]);

  const done = screens.filter((screen) => results[screen.id]).length;
  const percent = (screen: Screen) => {
    const result = results[screen.id];
    return !result ? -1 : failed(result) ? 101 : result.percent;
  };
  const measured = screens.filter((screen) => results[screen.id] && !failed(results[screen.id]));
  // Sorted once everything is measured: a card does not move under the pointer.
  const listed = done === screens.length ? [...screens].sort((a, b) => percent(b) - percent(a)) : screens;
  const close = measured.filter((screen) => percent(screen) < 3).length;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-4 py-4 sm:px-7">
        <div className="flex">{back}</div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-bold text-ink">Comparer à Figma</h1>
          {screens.length > 0 && (done < screens.length ? (
            <span className="inline-flex items-center gap-2 text-sm text-ink-muted" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {done} sur {screens.length}
            </span>
          ) : (
            <>
              <span className="text-sm text-ink-muted" role="status">{close} sur {plural(screens.length, "écran fidèle", "écrans fidèles")}</span>
              <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Comparer de nouveau" title="Comparer de nouveau" onClick={() => {
                again.current = true;
                setRun((value) => value + 1);
              }}>
                <RefreshCw className="h-4 w-4" aria-hidden />
              </button>
            </>
          ))}
        </div>

        {without.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-surface px-4 py-3 text-sm text-ink-body">
            <span className="min-w-0 flex-1">
              {screens.length ? `${plural(without.length, "écran", "écrans")} sans image Figma : ${without.slice(0, 4).map((screen) => screen.name).join(", ")}${without.length > 4 ? "…" : ""}. ` : "Aucune image Figma dans le dossier importé. "}
              Exportez chaque écran en PNG depuis Figma, sous le nom de l’écran.
            </span>
            <label className="btn-soft btn-sm cursor-pointer">
              Ajouter les images
              <input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.zip" className="sr-only" onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                if (files.length) void onFiles(files);
              }} />
            </label>
          </div>
        )}

        <ul className="grid gap-4 lg:grid-cols-2">
          {listed.map((screen) => {
            const result = results[screen.id];
            const ok = result && !failed(result) ? result : null;
            const lines = ok && ok.percent >= 1 ? reasons(model, screen, ok, absent) : [];
            const open = (node?: string) => onOpen(screen.id, ok?.highlight ?? null, node);
            return (
              <li key={screen.id} className="flex flex-col gap-3 rounded-[12px] border border-line bg-surface p-4">
                <div className="flex items-center gap-3">
                  <h2 className="min-w-0 flex-1 truncate text-sm font-bold text-ink">{screen.name}</h2>
                  {!result ? <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" aria-label="Mesure en cours" />
                    : ok ? <span className={`chip ${gapTone(ok.percent)}`}>{gapText(ok.percent)}</span>
                      : <span className="chip chip-warning">Non mesuré</span>}
                </div>
                <button type="button" className="grid grid-cols-2 gap-3 text-left" aria-label={`Comparer « ${screen.name} »`} onClick={() => open()}>
                  <Thumb title="Figma"><img src={screen.reference!} alt="" className="w-full" loading="lazy" /></Thumb>
                  <Thumb title="ProtoLab">
                    {ok && <img src={ok.render} alt="" className="w-full" />}
                    {ok && <img src={ok.highlight} alt="" className="absolute left-0 top-0 w-full" />}
                  </Thumb>
                </button>
                {failed(result) && <p className="text-[13px] text-ink-muted">{result.error}</p>}
                {ok?.heights && <p className="text-[13px] text-ink-muted">Hauteur : {ok.heights[0]} dans Figma, {ok.heights[1]} dans ProtoLab</p>}
                {lines.length > 0 && (
                  <ul className="flex flex-col gap-1 text-[13px]">
                    {lines.map((line) => (
                      <li key={line.id}>
                        <button type="button" className="max-w-full truncate text-left text-ink-body hover:underline" onClick={() => open(line.id)}>
                          {line.label}{line.why && <span className="text-ink-muted"> · {line.why}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}

function Thumb({ title, children }: { title: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-ink-muted">{title}</span>
      <span className="relative block max-h-[360px] overflow-hidden rounded-[8px] border border-line bg-[#FFFFFF]">{children}</span>
    </span>
  );
}
