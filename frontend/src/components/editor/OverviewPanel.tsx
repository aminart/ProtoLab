import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Flag, Loader2, Minus, Plus, Sparkles, TriangleAlert, Wand2, X } from "lucide-react";
import { readiness } from "./readiness";
import { BatchPanel, ReadinessPanel } from "./ToolsPanels";
import { Player } from "../../player/Player";
import { ErrorBoundary } from "../ErrorBoundary";
import type { Model, Screen } from "../../player/types";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import { captureScreens } from "../../lib/capture";
import type { MatchProposal, Structure, StructureScreen } from "../../lib/types";
import { useToast } from "../Toasts";
import { wiredTargets } from "./describe";

const CARD = 208;
const THUMB = CARD - 2;
const EXTRA_KINDS = { modal: "modale", error: "message d’erreur", success: "message de succès", info: "message d’information" } as const;
const STATUS = { existing: "existant", new: "à faire", redo: "à refaire" } as const;

interface Graph {
  wired: Map<string, Set<string>>;
  incoming: Map<string, number>;
}

/** Les liens réellement câblés : liens Figma, liens ajoutés, listes ; un écran sans maquette mène à ses liens prévus. */
function buildGraph(model: Model): Graph {
  const wired = new Map<string, Set<string>>();
  const incoming = new Map<string, number>();
  for (const screen of model.screens) {
    const targets = screen.root ? wiredTargets(screen) : new Set(screen.links.map((link) => link.target));
    targets.delete(screen.id);
    wired.set(screen.id, targets);
    for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  return { wired, incoming };
}

/**
 * Vue d'ensemble : tous les écrans du projet. Avec une arborescence Mapline, ils sont rangés comme
 * dans Mapline ; les écrans prévus sans maquette, les modales manquantes et les maquettes hors
 * arborescence sont signalés et peuvent être rattachés d'un clic.
 */
export type OverviewTool = "readiness" | "batch" | null;

export function OverviewPanel({ projectId, model, structure, llmReady, vision, missingImages, tool, onTool, onOpen, onOpenNode, onChanged }: {
  projectId: string;
  model: Model;
  structure: Structure;
  llmReady: boolean;
  vision: boolean;
  missingImages: number;
  tool: OverviewTool;
  onTool: (tool: OverviewTool) => void;
  onOpen: (screenId: string) => void;
  onOpenNode: (screenId: string, nodeId?: string) => void;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const issues = useMemo(() => readiness(model, missingImages), [model, missingImages]);
  const warnings = issues.filter((issue) => issue.level === "warning").length;
  const [zoom, setZoom] = useState(0.85);
  const [matching, setMatching] = useState<string | null>(null);
  const [proposals, setProposals] = useState<MatchProposal[] | null>(null);
  const graph = useMemo(() => buildGraph(model), [model]);
  const modelScreens = useMemo(() => new Map(model.screens.map((screen) => [screen.id, screen])), [model]);
  const names = useMemo(() => new Map(structure.screens.map((screen) => [screen.id, screen.name])), [structure]);
  const mapline = structure.source === "mapline";

  const act = async (task: () => Promise<unknown>) => {
    try {
      await task();
      await onChanged();
    } catch (error) {
      toast("error", (error as Error).message);
    }
  };

  const planned = structure.screens.filter((screen) => screen.mapline && !screen.mapline.extra_kind);
  const outside = structure.screens.filter((screen) => screen.kind === "figma_only" && !screen.excluded);
  const missing = structure.screens.filter((screen) => screen.kind === "deduced" && !screen.excluded);
  const toWire = model.screens.reduce(
    (count, screen) => count + (screen.root ? new Set(screen.links.filter((link) => link.source !== "global" && !graph.wired.get(screen.id)?.has(link.target)).map((link) => link.target)).size : 0),
    0,
  );
  const canMatch = outside.length > 0 && (missing.length > 0 || structure.missing_extras.length > 0);

  const propose = async () => {
    try {
      let images: Record<string, string> = {};
      if (vision) {
        setMatching("Capture des maquettes…");
        images = await captureScreens(model, outside.slice(0, 12).map((screen) => screen.id));
      }
      setMatching("Le modèle compare les maquettes aux écrans prévus…");
      const result = await api.matchScreens(projectId, images);
      setProposals(result.proposals);
      if (!result.proposals.length) toast("info", "Le modèle n’a trouvé aucune correspondance assez sûre.");
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setMatching(null);
    }
  };

  const usedFrames = new Set(structure.screens.filter((screen) => screen.frame && screen.kind !== "figma_only").map((screen) => screen.frame));
  const freeFrames = structure.frames.filter((frame) => !usedFrames.has(frame.id));

  const card = (screen: StructureScreen) => (
    <OverviewCard
      key={screen.id}
      screen={screen}
      modelScreen={modelScreens.get(screen.id)}
      model={model}
      names={names}
      start={model.start === screen.id}
      wired={graph.wired.get(screen.id) ?? new Set()}
      incoming={graph.incoming.get(screen.id) ?? 0}
      freeFrames={freeFrames}
      allFrames={structure.frames}
      missingTargets={missing}
      onOpen={() => onOpen(screen.id)}
      onFrame={(frame) => act(() => api.updateScreen(projectId, screen.id, { frame }))}
      onAttach={(target) => act(() => api.updateScreen(projectId, target, { frame: screen.frame ?? undefined }))}
      onExclude={(excluded) => act(() => api.updateScreen(projectId, screen.id, { excluded }))}
      onStart={() => act(() => api.setStart(projectId, screen.id))}
    />
  );

  const children = new Map<string | null, StructureScreen[]>();
  for (const screen of planned.filter((item) => !item.mapline!.global)) {
    const parent = screen.mapline!.parent;
    children.set(parent, [...(children.get(parent) ?? []), screen]);
  }
  for (const screen of structure.screens.filter((item) => item.mapline?.extra_kind)) {
    children.set(screen.mapline!.parent, [...(children.get(screen.mapline!.parent) ?? []), screen]);
  }
  const branch = (parent: string | null) => {
    const items = children.get(parent) ?? [];
    if (!items.length) return null;
    return (
      <ul className="ov-branch">
        {items.map((screen) => (
          <li key={screen.id} className="ov-node">
            {card(screen)}
            {branch(screen.id)}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
        <h1 className="text-base font-bold text-ink">Vue d’ensemble</h1>
        <p className="flex flex-wrap gap-1.5 text-xs">
          {mapline ? (
            <>
              <span className="chip">{plural(planned.length, "écran prévu", "écrans prévus")}</span>
              <span className={`chip ${missing.length ? "chip-warning" : "chip-success"}`}>{missing.length ? `${missing.length} sans maquette` : "Tous maquettés"}</span>
              {structure.missing_extras.length > 0 && <span className="chip chip-warning">{plural(structure.missing_extras.length, "modale ou message manquant", "modales ou messages manquants")}</span>}
              {outside.length > 0 && <span className="chip">{plural(outside.length, "maquette hors arborescence", "maquettes hors arborescence")}</span>}
            </>
          ) : (
            <span className="chip">{plural(model.screens.length, "écran", "écrans")}</span>
          )}
          {toWire > 0 && <span className="chip">{plural(toWire, "lien prévu à câbler", "liens prévus à câbler")}</span>}
        </p>
        <button type="button" aria-pressed={tool === "readiness"} className={`btn-sm ${tool === "readiness" ? "btn-soft" : "btn-ghost"}`} onClick={() => onTool(tool === "readiness" ? null : "readiness")}>
          {warnings ? <TriangleAlert className="h-4 w-4 text-warning-text" aria-hidden /> : <Check className="h-4 w-4 text-success-text" aria-hidden />}
          Prêt pour un test ?{warnings ? ` (${warnings})` : ""}
        </button>
        <button type="button" aria-pressed={tool === "batch"} className={`btn-sm ${tool === "batch" ? "btn-soft" : "btn-ghost"}`} onClick={() => onTool(tool === "batch" ? null : "batch")}>
          <Wand2 className="h-4 w-4" aria-hidden />
          Tout rendre interactif
        </button>
        {canMatch && (
          <button
            type="button"
            className="btn-soft btn-sm"
            disabled={!llmReady || matching !== null}
            title={llmReady ? (vision ? "Le modèle regarde les maquettes et lit leurs textes" : "Le modèle lit les textes des maquettes") : "Configurez d’abord la connexion au modèle IA"}
            onClick={propose}
          >
            {matching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
            {matching ?? "Proposer des rapprochements"}
          </button>
        )}
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Dézoomer" onClick={() => setZoom((value) => Math.max(0.3, +(value - 0.15).toFixed(2)))}>
            <Minus className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" className="min-w-[52px] rounded-md px-1 text-xs font-medium text-ink-muted hover:bg-surface-3" onClick={() => setZoom(1)} title="Taille réelle">
            {Math.round(zoom * 100)} %
          </button>
          <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Zoomer" onClick={() => setZoom((value) => Math.min(1.3, +(value + 0.15).toFixed(2)))}>
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="min-h-[480px] flex-1 overflow-auto bg-surface-2">
        <div className="flex w-max min-w-full flex-col gap-8 p-6" style={{ zoom }}>
          {mapline && !planned.length && <p className="text-sm text-ink-muted">L’arborescence est vide.</p>}
          {tool === "readiness" && <ReadinessPanel issues={issues} onOpen={onOpenNode} />}
          {tool === "batch" && <BatchPanel projectId={projectId} model={model} vision={vision} llmReady={llmReady} onDone={onChanged} onOpen={onOpen} />}
          {proposals && proposals.length > 0 && (
            <section className="flex max-w-[720px] flex-col gap-2 rounded-xl border border-line bg-surface p-4" aria-label="Rapprochements proposés">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-ia" aria-hidden />
                <h2 className="flex-1 text-sm font-bold text-ink">Rapprochements proposés par le modèle</h2>
                <button type="button" className="nn-icon-btn h-7 w-7" aria-label="Fermer les propositions" onClick={() => setProposals(null)}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              <p className="text-xs text-ink-subtle">Rien n’est appliqué sans vous : acceptez celles qui sont justes.</p>
              <ul className="flex flex-col gap-2">
                {proposals.map((item) => (
                  <li key={item.frame} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-ink">« {item.frame_name} »</span>
                      <span className="text-ink-muted"> est </span>
                      <span className="font-medium text-ink">{item.screen_name}</span>
                      {item.reason && <span className="block text-xs text-ink-subtle">{item.reason}</span>}
                    </span>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={async () => {
                        await act(() => api.updateScreen(projectId, item.screen, { frame: item.frame_id }));
                        setProposals((items) => (items ?? []).filter((other) => other.frame !== item.frame));
                      }}
                    >
                      <Check className="h-4 w-4" aria-hidden />
                      Accepter
                    </button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setProposals((items) => (items ?? []).filter((other) => other.frame !== item.frame))}>
                      Ignorer
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {mapline ? (
            <div className="ov-tree">{branch(null)}</div>
          ) : (
            structure.modules.map((module) => {
              const items = module.screens.map((id) => structure.screens.find((screen) => screen.id === id)).filter((screen): screen is StructureScreen => Boolean(screen) && !screen!.excluded);
              if (!items.length) return null;
              return (
                <section key={module.id} className="flex flex-col gap-3">
                  {structure.modules.length > 1 && <h2 className="text-sm font-bold text-ink">{module.title}</h2>}
                  <div className="flex flex-wrap items-start gap-4">{items.map(card)}</div>
                </section>
              );
            })
          )}
          {mapline && planned.some((screen) => screen.mapline!.global) && (
            <section className="flex flex-col gap-3 border-t border-line pt-6">
              <h2 className="text-sm font-bold text-ink">
                Écrans globaux <span className="font-normal text-ink-subtle">· accessibles depuis tous les écrans</span>
              </h2>
              <div className="flex flex-wrap items-start gap-4">{planned.filter((screen) => screen.mapline!.global).map(card)}</div>
            </section>
          )}
          {mapline && outside.length > 0 && (
            <section className="flex flex-col gap-3 border-t border-line pt-6">
              <h2 className="text-sm font-bold text-ink">
                Maquettes hors arborescence <span className="font-normal text-ink-subtle">· à rattacher à un écran prévu, ou à masquer</span>
              </h2>
              <div className="flex flex-wrap items-start gap-4">{outside.map(card)}</div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function OverviewCard({ screen, modelScreen, model, names, start, wired, incoming, freeFrames, allFrames, missingTargets, onOpen, onFrame, onAttach, onExclude, onStart }: {
  screen: StructureScreen;
  modelScreen: Screen | undefined;
  model: Model;
  names: Map<string, string>;
  start: boolean;
  wired: Set<string>;
  incoming: number;
  freeFrames: { id: string; name: string }[];
  allFrames: { id: string; name: string }[];
  missingTargets: StructureScreen[];
  onOpen: () => void;
  onFrame: (frame: string) => void;
  onAttach: (target: string) => void;
  onExclude: (excluded: boolean) => void;
  onStart: () => void;
}) {
  const place = screen.mapline;
  const outside = screen.kind === "figma_only";
  const extra = place?.extra_kind;
  const plannedTargets = [...new Set(screen.links.filter((link) => link.source !== "global").map((link) => link.target))];
  const unwired = modelScreen?.root ? plannedTargets.filter((target) => !wired.has(target)) : [];
  const shown = [...wired].filter((target) => names.has(target) && !(modelScreen?.links ?? []).some((link) => link.target === target && link.source === "global"));
  const missingExtras = (place?.extras ?? []).filter((item) => !names.has(item.id));
  const unreachable = !start && !place?.global && incoming === 0 && !screen.excluded;
  const status = place && !extra ? STATUS[place.status] : null;

  return (
    <article
      className={`flex shrink-0 flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-[0_1px_2px_rgba(16,24,40,.06)] ${start ? "border-accent" : "border-line"} ${screen.excluded ? "opacity-60" : ""}`}
      style={{ width: CARD }}
    >
      <button type="button" className="flex items-center gap-1.5 px-2.5 py-2 text-left hover:bg-surface-3 disabled:hover:bg-transparent" onClick={onOpen} disabled={!modelScreen} title={modelScreen ? `Ouvrir ${screen.name}` : undefined}>
        {start && <Flag className="h-3.5 w-3.5 shrink-0 text-accent" aria-label="Écran de départ" />}
        <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-ink" title={screen.name}>
          {screen.name}
        </span>
        {extra && <span className="text-[11px] text-ink-subtle">{EXTRA_KINDS[extra]}</span>}
        {status && <span className="text-[11px] text-ink-subtle">{status}</span>}
      </button>

      {modelScreen?.root ? (
        <button type="button" className="block border-y border-line bg-[#FFFFFF]" onClick={onOpen} aria-label={`Ouvrir ${screen.name}`}>
          <Thumbnail model={model} screen={modelScreen} />
        </button>
      ) : (
        <div className="mx-2.5 flex min-h-[96px] flex-col gap-1 rounded-lg border-[1.5px] border-dashed border-line-strong px-2.5 py-2">
          <span className={`text-xs font-medium ${screen.excluded ? "text-ink-subtle" : "text-warning-text"}`}>{screen.excluded ? "Masqué" : "Sans maquette"}</span>
          {place?.note && <p className="line-clamp-4 text-[11px] leading-snug text-ink-muted">{place.note}</p>}
        </div>
      )}

      <div className="flex flex-col gap-1.5 px-2.5 py-2 text-[11px]">
        {screen.kind === "deduced" && !screen.excluded && allFrames.length > 0 && (
          <FramePicker label="Associer une maquette…" frames={freeFrames} allFrames={allFrames} onPick={onFrame} />
        )}
        {screen.match === "auto" && (screen.match_score ?? 3) < 3 && (
          <div className="flex flex-col gap-1 rounded-md bg-warning-soft px-2 py-1.5 text-warning-text">
            <span>Rapprochée par le nom de « {allFrames.find((frame) => frame.id === screen.frame)?.name} » : à vérifier.</span>
            <div className="flex items-center gap-2">
              <button type="button" className="inline-flex items-center gap-1 font-medium underline" onClick={() => screen.frame && onFrame(screen.frame)}>
                <Check className="h-3 w-3" aria-hidden />
                C’est bien elle
              </button>
              <FramePicker label="Changer" frames={freeFrames} allFrames={allFrames} onPick={onFrame} compact />
            </div>
          </div>
        )}
        {outside && (
          <div className="flex flex-col gap-1">
            {missingTargets.length > 0 && (
              <select className="input-area min-h-[30px] py-0.5 text-[11px]" value="" aria-label={`Rattacher ${screen.name} à un écran prévu`} onChange={(event) => event.target.value && onAttach(event.target.value)}>
                <option value="">Rattacher à un écran prévu…</option>
                {missingTargets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="self-start font-medium text-accent hover:underline" onClick={() => onExclude(true)}>
              Masquer du prototype
            </button>
          </div>
        )}
        {screen.excluded && (
          <button type="button" className="self-start font-medium text-accent hover:underline" onClick={() => onExclude(false)}>
            Afficher
          </button>
        )}

        {(shown.length > 0 || unwired.length > 0) && (
          <ul className="flex flex-wrap gap-1" aria-label="Liens">
            {shown.map((target) => (
              <li key={target} className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-accent-ink" title={`Câblé : mène à ${names.get(target)}`}>
                <ArrowRight className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{names.get(target)}</span>
              </li>
            ))}
            {unwired.map((target) => (
              <li key={target} className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-dashed border-line-strong px-1.5 py-0.5 text-ink-subtle" title={`Prévu, pas encore câblé : ${names.get(target)}`}>
                <ArrowRight className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{names.get(target)}</span>
                <span className="sr-only">(à câbler)</span>
              </li>
            ))}
          </ul>
        )}
        {missingExtras.map((item) => (
          <span key={item.id} className="inline-flex items-start gap-1 text-warning-text">
            <TriangleAlert className="mt-px h-3 w-3 shrink-0" aria-hidden />
            Manque : {EXTRA_KINDS[item.kind]} « {item.name} »
          </span>
        ))}
        {unreachable && modelScreen && <span className="text-ink-subtle">Aucun lien n’y mène encore.</span>}
        {!start && modelScreen && (
          <button type="button" className="self-start text-ink-subtle hover:text-accent hover:underline" onClick={onStart}>
            Commencer le test ici
          </button>
        )}
      </div>
    </article>
  );
}

function FramePicker({ label, frames, allFrames, onPick, compact }: {
  label: string;
  frames: { id: string; name: string }[];
  allFrames: { id: string; name: string }[];
  onPick: (frame: string) => void;
  compact?: boolean;
}) {
  const free = new Set(frames.map((frame) => frame.id));
  return (
    <select
      className={`input-area min-h-[30px] py-0.5 text-[11px] ${compact ? "w-auto flex-1" : ""}`}
      value=""
      aria-label={label}
      onChange={(event) => event.target.value && onPick(event.target.value)}
    >
      <option value="">{label}</option>
      {frames.length > 0 && (
        <optgroup label="Maquettes libres">
          {frames.map((frame) => (
            <option key={frame.id} value={frame.id}>
              {frame.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Déjà utilisées">
        {allFrames.filter((frame) => !free.has(frame.id)).map((frame) => (
          <option key={frame.id} value={frame.id}>
            {frame.name}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

/** Miniature fidèle de l'écran, rendue seulement quand elle approche de la zone visible. */
export function Thumbnail({ model, screen, width = THUMB, maxHeight = 220 }: { model: Model; screen: Screen; width?: number; maxHeight?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const scale = width / Math.max(screen.width, 1);
  const height = Math.min(screen.height * scale, maxHeight);

  useEffect(() => {
    const element = box.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setVisible(true), { rootMargin: "400px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    // Nothing inside a thumbnail can be focused or clicked.
    box.current?.firstElementChild?.setAttribute("inert", "");
  }, [visible]);

  return (
    <div ref={box} className="relative overflow-hidden" style={{ width, height }} aria-hidden>
      {visible && (
        <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ width: screen.width, transform: `scale(${scale})` }}>
          <ErrorBoundary fallback={<span className="block p-2 text-[11px] text-ink-subtle">Aperçu indisponible</span>}>
            <Player model={model} initialScreen={screen.id} mode="edit" />
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
}
