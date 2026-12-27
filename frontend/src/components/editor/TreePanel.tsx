import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { ArrowUpRight, Check, Flag, Globe, GripVertical, Layers, Loader2, Minus, MonitorSmartphone, MoreHorizontal, Network, Plus, Sparkles, Trash2, TriangleAlert, Undo2, Wand2, X } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import { usePersistentState } from "../../lib/usePersistentState";
import type { Structure, TreeCard, TreeCardKind, TreeTrayItem, TreeView } from "../../lib/types";
import type { Model, Screen } from "../../player/types";
import { ConfirmDialog } from "../ConfirmDialog";
import { useToast } from "../Toasts";
import { readiness } from "./readiness";
import { Proposals, ScreenBoard, ScreenLinks, Thumbnail, buildGraph, useMatching } from "./ScreenBoard";
import { BatchPanel, ReadinessPanel } from "./ToolsPanels";

/** What is being dragged: a mockup of the tray (or of a card), or a card to move in the tree. */
type Dragged = { kind: "frame"; frame: string } | { kind: "card"; id: string };
const DRAG_TYPE = "application/x-protolab";

const KIND_LABELS: Record<TreeCardKind, string> = { screen: "Écran", modal: "Modale", error: "Message d’erreur", success: "Message de succès", info: "Message d’information" };
const SCENARIO_LABELS = { empty: "Vide", error: "Erreur", loading: "Chargement" } as const;
const STATUS = { existing: ["existant", "chip"], new: ["à faire", "chip-accent chip"], redo: ["à refaire", "chip-warning chip"] } as const;

/** The panel open above the cards: what blocks a test, or the chat run on every screen. */
export type TreeTool = "readiness" | "batch" | null;

/**
 * Tous les écrans et leurs liens. L'arbre du prototype : les cartes (venues de Mapline ou créées à la main), sur lesquelles on
 * dépose les maquettes Figma — l'écran de la carte, puis ses états (vide, erreur, filtre ouvert…).
 * Sans arbre, les écrans comme Mapline ou Figma les donnent, et de quoi construire l'arbre.
 */
export function TreePanel({ projectId, model, structure, direct, llmReady, vision, missingImages, tool, onTool, onOpen, onOpenNode, onRemoved, onChanged }: {
  projectId: string;
  model: Model;
  structure: Structure;
  /** A project fed by the Figma plugin: its screens as they come, without a tree to build. */
  direct: boolean;
  llmReady: boolean;
  vision: boolean;
  missingImages: number;
  tool: TreeTool;
  onTool: (tool: TreeTool) => void;
  onOpen: (screenId: string) => void;
  onOpenNode: (screenId: string, nodeId?: string) => void;
  onRemoved: (message: string) => Promise<void> | void;
  onChanged: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [zoom, setZoom] = usePersistentState("tree-zoom", 1);
  const issues = useMemo(() => readiness(model, missingImages), [model, missingImages]);
  const warnings = issues.filter((issue) => issue.level === "warning").length;
  const graph = useMemo(() => buildGraph(model), [model]);
  const names = useMemo(() => new Map(structure.screens.map((screen) => [screen.id, screen.name])), [structure]);
  const matching = useMatching({ projectId, model, structure, vision });
  const [view, setView] = useState<TreeView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [restart, setRestart] = useState<"mapline" | "frames" | "empty" | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.tree(projectId).then((loaded) => !cancelled && setView(loaded)).catch((error: Error) => toast("error", error.message));
    return () => {
      cancelled = true;
    };
  }, [projectId, toast]);

  const act = useCallback(async (label: string, run: () => Promise<TreeView>) => {
    setBusy(label);
    try {
      const next = await run();
      setView(next);
      await onChanged();
      return next;
    } catch (error) {
      toast("error", (error as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  }, [onChanged, toast]);

  // The model screen that shows a frame: to draw its miniature.
  const screenOfFrame = useMemo(() => {
    const byId = new Map(model.screens.map((screen) => [screen.id, screen]));
    const map = new Map<string, Screen>();
    for (const item of structure.screens) {
      const screen = item.frame ? byId.get(item.id) : undefined;
      if (item.frame && screen) map.set(item.frame, screen);
    }
    return map;
  }, [model, structure]);

  if (!view) {
    return (
      <div className="flex flex-1 items-center justify-center p-10 text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      </div>
    );
  }

  const toLink = model.screens.reduce(
    (count, screen) => count + (screen.root ? new Set(screen.links.filter((link) => link.source !== "global" && !graph.wired.get(screen.id)?.has(link.target)).map((link) => link.target)).size : 0),
    0,
  );
  const linkChip = toLink > 0 && <span className="chip">{plural(toLink, "lien prévu à relier", "liens prévus à relier")}</span>;
  const tools = (
    <>
      <button type="button" aria-pressed={tool === "readiness"} className={`btn-sm ${tool === "readiness" ? "btn-soft" : "btn-ghost"}`} onClick={() => onTool(tool === "readiness" ? null : "readiness")}>
        {warnings ? <TriangleAlert className="h-4 w-4 text-warning-text" aria-hidden /> : <Check className="h-4 w-4 text-success-text" aria-hidden />}
        Prêt pour un test ?{warnings ? ` (${warnings})` : ""}
      </button>
      <button type="button" aria-pressed={tool === "batch"} className={`btn-sm ${tool === "batch" ? "btn-soft" : "btn-ghost"}`} onClick={() => onTool(tool === "batch" ? null : "batch")}>
        <Wand2 className="h-4 w-4" aria-hidden />
        Tout rendre interactif
      </button>
    </>
  );
  const zoomer = (
    <div className="flex items-center gap-1" role="group" aria-label="Zoom">
      <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Dézoomer" onClick={() => setZoom((value) => Math.max(0.4, +(value - 0.15).toFixed(2)))}>
        <Minus className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className="min-h-[32px] min-w-[52px] rounded-md px-1 text-xs font-medium text-ink-muted hover:bg-surface-3" onClick={() => setZoom(1)} title="Revenir à 100 %">
        {Math.round(zoom * 100)} %
      </button>
      <button type="button" className="nn-icon-btn h-8 w-8" aria-label="Zoomer" onClick={() => setZoom((value) => Math.min(1.3, +(value + 0.15).toFixed(2)))}>
        <Plus className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
  const openTool = tool && (
    <div className="mb-6 flex flex-col">
      {tool === "readiness" && <ReadinessPanel issues={issues} onOpen={onOpenNode} />}
      {tool === "batch" && <BatchPanel projectId={projectId} model={model} vision={vision} llmReady={llmReady} onDone={async () => void (await onChanged())} onOpen={onOpen} />}
    </div>
  );

  if (!view.exists) {
    const missing = structure.screens.filter((screen) => screen.kind === "deduced" && !screen.excluded).length;
    return (
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
          <h1 className="text-base font-bold text-ink">Arbre</h1>
          <p className="flex flex-wrap gap-1.5 text-xs">
            <span className="chip">{plural(model.screens.length, "écran", "écrans")}</span>
            {missing > 0 && <span className="chip chip-warning">{missing} sans maquette</span>}
            {structure.missing_extras.length > 0 && <span className="chip chip-warning">{plural(structure.missing_extras.length, "modale ou message manquant", "modales ou messages manquants")}</span>}
            {linkChip}
          </p>
          {tools}
          {matching.possible && (
            <button
              type="button"
              className="btn-soft btn-sm"
              disabled={!llmReady || matching.matching !== null}
              title={llmReady ? (vision ? "Le modèle regarde les maquettes et lit leurs textes" : "Le modèle lit les textes des maquettes") : "Configurez d’abord la connexion au modèle IA"}
              onClick={() => void matching.propose()}
            >
              {matching.matching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {matching.matching ?? "Proposer des rapprochements"}
            </button>
          )}
          <span className="ml-auto">{zoomer}</span>
        </div>
        <div className="min-h-[480px] flex-1 overflow-auto bg-surface-2 p-6">
          {openTool}
          {!direct && (
            <StartTree view={view} busy={busy} onCreate={(origin) => void act("create", async () => {
              const created = await api.createTree(projectId, origin);
              if (created.auto_placed) toast("success", `${plural(created.auto_placed, "maquette rangée", "maquettes rangées")} d’office : même nom que la carte.`);
              return created;
            })} />
          )}
          <div className="flex w-max min-w-full flex-col gap-8" style={{ zoom }}>
            {matching.proposals && (
              <Proposals items={matching.proposals} onChange={matching.setProposals} onAccept={async (item) => {
                try {
                  await api.updateScreen(projectId, item.screen, { frame: item.frame_id });
                  await onChanged();
                } catch (error) {
                  toast("error", (error as Error).message);
                }
              }} />
            )}
            <ScreenBoard projectId={projectId} model={model} structure={structure} onOpen={onOpen} onChanged={onChanged} />
          </div>
        </div>
      </main>
    );
  }

  const place = (frame: string, card: string | null, role?: "screen" | "state" | "alt") => {
    setPicked(null);
    return act("place", () => api.place(projectId, frame, card, role));
  };
  const read = (event: DragEvent): Dragged | null => {
    try {
      return JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as Dragged;
    } catch {
      return dragged;
    }
  };
  const start = (event: DragEvent, item: Dragged) => {
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
    event.dataTransfer.effectAllowed = "move";
    setDragged(item);
  };
  const dropFrame = (card: string, role?: "screen" | "state" | "alt") => (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const item = read(event);
    setDragged(null);
    if (item?.kind === "frame") void place(item.frame, card, role);
    if (item?.kind === "card" && item.id !== card) void act("move", () => api.updateCard(projectId, item.id, { parent: card }));
  };

  const children = new Map<string | null, TreeCard[]>();
  const byId = new Map(view.cards.map((card) => [card.id, card]));
  // A card whose parents loop back on themselves, or lead to a card that is gone, goes to the top.
  const reachesTop = (card: TreeCard) => {
    const seen = new Set<string>();
    let parent = card.parent;
    while (parent) {
      if (seen.has(parent) || !byId.has(parent)) return false;
      seen.add(parent);
      parent = byId.get(parent)!.parent;
    }
    return true;
  };
  for (const card of view.cards) {
    if (card.global) continue;
    const parent = card.parent && reachesTop(card) ? card.parent : null;
    children.set(parent, [...(children.get(parent) ?? []), card]);
  }
  const globals = view.cards.filter((card) => card.global);
  const suggested = view.tray.filter((item) => item.suggestion).length;
  const withoutScreen = view.cards.filter((card) => card.kind === "screen" && !card.screen).length;

  const byScreen = new Map(structure.screens.map((screen) => [screen.id, screen]));
  const linksOf = (card: TreeCard) => {
    const screen = byScreen.get(card.id);
    if (!screen) return null;
    return <ScreenLinks screen={screen} modelScreen={model.screens.find((item) => item.id === card.id)} names={names} wired={graph.wired.get(card.id) ?? new Set()}
      reachable={view.start === card.id || card.global || (graph.incoming.get(card.id) ?? 0) > 0 || screen.excluded} />;
  };
  const cardNode = (card: TreeCard) => (
    <CardBox
      key={card.id}
      card={card}
      start={view.start === card.id}
      links={linksOf(card)}
      screenOfFrame={screenOfFrame}
      model={model}
      dragging={dragged}
      picked={picked}
      onDragStart={start}
      onDragEnd={() => setDragged(null)}
      onDropFrame={dropFrame}
      onPlacePicked={(role) => picked && void place(picked, card.id, role)}
      onUnplace={(frame) => void place(frame, null)}
      onRenameState={(frame, name) => void act("state", () => api.renameState(projectId, frame, name))}
      onRename={(name) => void act("rename", () => api.updateCard(projectId, card.id, { name }))}
      onAddChild={(name, kind) => void act("add", () => api.addCard(projectId, { name, parent: card.id, kind }))}
      onKind={(kind) => void act("kind", () => api.updateCard(projectId, card.id, { kind }))}
      onGlobal={(value) => void act("global", () => api.updateCard(projectId, card.id, value ? { is_global: true } : { is_global: false, parent: "" }))}
      onStart={() => void act("start", async () => {
        await api.setStart(projectId, card.id);
        return api.tree(projectId);
      })}
      onDelete={() => void act("delete", () => api.deleteCard(projectId, card.id)).then((done) => done && onRemoved(`Carte « ${card.name} » supprimée.`))}
      onOpen={() => onOpen(card.id)}
      onOpenState={(frame) => {
        const screen = screenOfFrame.get(frame);
        if (screen) onOpen(screen.id);
      }}
    />
  );
  const branch = (parent: string | null): ReactNode => {
    const items = children.get(parent) ?? [];
    if (!items.length) return null;
    return (
      // The top of the tree wraps: many cards without parent (made from the mockups) stay readable.
      <ul className={parent === null ? "ov-branch flex-wrap gap-y-8" : "ov-branch"}>
        {items.map((card) => (
          <li key={card.id} className="ov-node">
            {cardNode(card)}
            {branch(card.id)}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
          <h1 className="text-base font-bold text-ink">Arbre</h1>
          <p className="flex flex-wrap gap-1.5 text-xs">
            <span className="chip">{view.source === "mapline" ? "Depuis Mapline" : "Cartes créées à la main"}</span>
            <span className={`chip ${withoutScreen ? "chip-warning" : "chip-success"}`}>
              {withoutScreen ? plural(withoutScreen, "carte sans maquette", "cartes sans maquette") : "Chaque carte a sa maquette"}
            </span>
            <span className="chip">{plural(view.placed, "maquette rangée", "maquettes rangées")} sur {view.frames}</span>
            {linkChip}
          </p>
          {tools}
          <form
            className="ml-auto flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newName.trim()) return;
              void act("add", () => api.addCard(projectId, { name: newName.trim() })).then(() => setNewName(""));
            }}
          >
            <label className="sr-only" htmlFor="tree-new-card">Nom de la nouvelle carte</label>
            <input id="tree-new-card" className="input-area h-9 w-40 py-0 text-[13px]" placeholder="Nouvelle carte…" value={newName} onChange={(event) => setNewName(event.target.value)} />
            <button type="submit" className="btn-soft btn-sm" disabled={!newName.trim() || busy === "add"}>
              <Plus className="h-4 w-4" aria-hidden />
              Carte
            </button>
          </form>
          <select
            aria-label="Recommencer l’arbre"
            className="input-area h-9 min-h-0 w-auto py-0 text-[13px]"
            value=""
            onChange={(event) => setRestart((event.target.value || null) as typeof restart)}
          >
            <option value="">Recommencer…</option>
            {view.has_mapline && <option value="mapline">Depuis Mapline</option>}
            <option value="frames">Une carte par maquette</option>
            <option value="empty">Arbre vide</option>
          </select>
          {zoomer}
        </div>

        <div
          className="min-h-0 flex-1 overflow-auto bg-surface-2 p-6"
          onDragOver={(event) => dragged?.kind === "card" && event.preventDefault()}
          onDrop={(event) => {
            const item = read(event);
            setDragged(null);
            if (item?.kind === "card") void act("move", () => api.updateCard(projectId, item.id, { parent: "" }));
          }}
        >
          {openTool}
          {view.cards.length === 0 ? (
            <div className="mx-auto max-w-md rounded-xl border-[1.5px] border-dashed border-line-strong p-8 text-center">
              <Network className="mx-auto h-8 w-8 text-ink-subtle" aria-hidden />
              <p className="mt-3 font-semibold text-ink">Créez la première carte</p>
              <p className="hint mt-1">Une carte = un écran du parcours. Nommez-la en haut (« Connexion »), puis glissez-y sa maquette depuis le tiroir.</p>
            </div>
          ) : (
            <div className="inline-flex min-w-full flex-col items-center gap-10" style={{ zoom }}>
              <div className="ov-tree">{branch(null)}</div>
              {globals.length > 0 && (
                <div className="flex flex-col items-center gap-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                    <Globe className="h-3.5 w-3.5" aria-hidden />
                    Écrans globaux · accessibles depuis tous les écrans
                  </p>
                  <div className="flex flex-wrap justify-center gap-4">{globals.map(cardNode)}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <Tray
        items={view.tray}
        screenOfFrame={screenOfFrame}
        model={model}
        picked={picked}
        suggested={suggested}
        busy={busy}
        onPick={(frame) => setPicked(picked === frame ? null : frame)}
        onDragStart={start}
        onDragEnd={() => setDragged(null)}
        onAccept={(item) => item.suggestion && void place(item.frame, item.suggestion.card, item.suggestion.role)}
        onAcceptAll={() => void act("suggestions", () => api.acceptSuggestions(projectId))}
        onDropBack={(event) => {
          event.preventDefault();
          const item = read(event);
          setDragged(null);
          if (item?.kind === "frame") void place(item.frame, null);
        }}
        dragging={dragged}
      />

      <ConfirmDialog
        open={restart !== null}
        title="Recommencer l’arbre ?"
        confirmLabel="Recommencer"
        onCancel={() => setRestart(null)}
        onConfirm={() => {
          const origin = restart!;
          setRestart(null);
          void act("create", () => api.createTree(projectId, origin, true));
        }}
      >
        <p>Les cartes actuelles et les maquettes rangées dessus seront remplacées. Les comportements déjà définis sur les écrans restent.</p>
      </ConfirmDialog>
    </div>
  );
}

function StartTree({ view, busy, onCreate }: { view: TreeView; busy: string | null; onCreate: (origin: "mapline" | "frames" | "empty") => void }) {
  const choices = [
    { origin: "mapline" as const, title: "Depuis l’arborescence Mapline", text: view.has_mapline ? "Une carte par écran prévu, ses modales et messages. Les maquettes de même nom sont rangées d’office." : "Importez d’abord l’arborescence Mapline (panneau de gauche).", disabled: !view.has_mapline },
    { origin: "frames" as const, title: "Une carte par maquette", text: "Chaque maquette Figma devient une carte ; « Panier – vide » devient un état de « Panier ».", disabled: !view.has_figma },
    { origin: "empty" as const, title: "Partir de zéro", text: "Créez les cartes à la main, puis glissez-y les maquettes.", disabled: false },
  ];
  return (
    <section className="mb-8 max-w-4xl rounded-xl border border-line bg-surface p-4" aria-labelledby="start-tree">
        <h2 id="start-tree" className="text-sm font-bold text-ink">Construire l’arbre du prototype</h2>
        <p className="mt-1 text-[13px] text-ink-muted">
          L’arbre range vos maquettes par écran, avec leurs états (liste vide, erreur, filtre ouvert…). Les liens entre écrans s’en déduisent.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {choices.map((choice) => (
            <button
              key={choice.origin}
              type="button"
              disabled={choice.disabled || busy !== null}
              onClick={() => onCreate(choice.origin)}
              className="card flex flex-col items-start gap-2 p-4 text-left transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-line"
            >
              <span className="font-semibold text-ink">{choice.title}</span>
              <span className="text-[13px] leading-snug text-ink-muted">{choice.text}</span>
            </button>
          ))}
        </div>
    </section>
  );
}

function CardBox({ card, start, links, screenOfFrame, model, dragging, picked, onDragStart, onDragEnd, onDropFrame, onPlacePicked, onUnplace, onRenameState, onRename, onAddChild, onKind, onGlobal, onStart, onDelete, onOpen, onOpenState }: {
  card: TreeCard;
  start: boolean;
  links: ReactNode;
  screenOfFrame: Map<string, Screen>;
  model: Model;
  dragging: Dragged | null;
  picked: string | null;
  onDragStart: (event: DragEvent, item: Dragged) => void;
  onDragEnd: () => void;
  onDropFrame: (card: string, role?: "screen" | "state" | "alt") => (event: DragEvent) => void;
  onPlacePicked: (role?: "screen" | "state" | "alt") => void;
  onUnplace: (frame: string) => void;
  onRenameState: (frame: string, name: string) => void;
  onRename: (name: string) => void;
  onAddChild: (name: string, kind: TreeCardKind) => void;
  onKind: (kind: TreeCardKind) => void;
  onGlobal: (value: boolean) => void;
  onStart: () => void;
  onDelete: () => void;
  onOpen: () => void;
  onOpenState: (frame: string) => void;
}) {
  const [over, setOver] = useState<"screen" | "state" | "alt" | "card" | null>(null);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [child, setChild] = useState<string | null>(null);
  const screen = card.screen ? screenOfFrame.get(card.screen) : undefined;
  const accepting = dragging !== null && !(dragging.kind === "card" && dragging.id === card.id);
  const zone = (name: "screen" | "state" | "alt" | "card") => ({
    onDragOver: (event: DragEvent) => {
      if (!accepting || (name !== "card" && dragging?.kind !== "frame")) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(name);
    },
    onDragLeave: () => setOver(null),
    onDrop: (event: DragEvent) => {
      setOver(null);
      onDropFrame(card.id, name === "card" ? undefined : name)(event);
    },
  });
  const overlay = card.kind !== "screen";

  return (
    <article
      className={`card w-[200px] text-left shadow-sm transition ${over === "card" ? "ring-2 ring-accent" : ""} ${overlay ? "border-dashed" : ""}`}
      {...zone("card")}
      aria-label={`Carte ${card.name}`}
    >
      <header
        className="flex cursor-grab items-start gap-1.5 border-b border-line px-2.5 py-2 active:cursor-grabbing"
        draggable
        onDragStart={(event) => onDragStart(event, { kind: "card", id: card.id })}
        onDragEnd={onDragEnd}
      >
        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              autoFocus
              className="input-area h-7 py-0 text-[13px]"
              defaultValue={card.name}
              aria-label="Nom de la carte"
              onBlur={(event) => {
                setRenaming(false);
                if (event.target.value.trim() && event.target.value !== card.name) onRename(event.target.value.trim());
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                if (event.key === "Escape") setRenaming(false);
              }}
            />
          ) : (
            <button type="button" className="block w-full truncate text-left text-sm font-semibold text-ink hover:text-accent" title="Cliquez pour renommer" onClick={() => setRenaming(true)}>
              {card.name}
            </button>
          )}
          <p className="mt-1 flex flex-wrap gap-1">
            {start && <span className="chip chip-success px-1.5 text-[11px]">Départ</span>}
            {overlay && <span className="chip px-1.5 text-[11px]">{KIND_LABELS[card.kind]}</span>}
            {card.status && <span className={`${STATUS[card.status][1]} px-1.5 text-[11px]`}>{STATUS[card.status][0]}</span>}
            {card.removed_from_mapline && <span className="chip chip-warning px-1.5 text-[11px]">Retirée de Mapline</span>}
            {card.screen && !card.screen_name && <span className="chip chip-warning px-1.5 text-[11px]" title="La maquette rangée ici n’est plus dans les exports Figma. Elle reviendra si vous la réimportez.">Maquette absente</span>}
          </p>
        </div>
        <div className="relative">
          <button type="button" className="nn-icon-btn h-7 w-7" aria-label={`Actions de la carte ${card.name}`} aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
          {menu && (
            <div className="absolute right-0 top-8 z-20 w-56 rounded-lg border border-line bg-surface p-1 text-[13px] shadow-lg" onMouseLeave={() => setMenu(false)}>
              <MenuItem onClick={() => { setMenu(false); setRenaming(true); }}>Renommer</MenuItem>
              <MenuItem onClick={() => { setMenu(false); onOpen(); }}><ArrowUpRight className="h-4 w-4" aria-hidden />Ouvrir l’écran</MenuItem>
              {!start && <MenuItem onClick={() => { setMenu(false); onStart(); }}><Flag className="h-4 w-4" aria-hidden />Commencer le test ici</MenuItem>}
              <MenuItem onClick={() => { setMenu(false); onGlobal(!card.global); }}><Globe className="h-4 w-4" aria-hidden />{card.global ? "Ne plus être global" : "Écran global (menu, compte…)"}</MenuItem>
              <label className="flex items-center gap-2 px-2 py-1.5 text-ink-muted">
                S’ouvre comme
                <select className="input-area h-7 min-h-0 flex-1 py-0 text-[12px]" value={card.kind} onChange={(event) => { setMenu(false); onKind(event.target.value as TreeCardKind); }}>
                  {(Object.keys(KIND_LABELS) as TreeCardKind[]).map((kind) => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}
                </select>
              </label>
              <MenuItem danger onClick={() => { setMenu(false); onDelete(); }}><Trash2 className="h-4 w-4" aria-hidden />Supprimer la carte</MenuItem>
            </div>
          )}
        </div>
      </header>

      <div className="space-y-2 p-2.5">
        {card.screen && screen ? (
          <div
            className={`group relative overflow-hidden rounded-lg border bg-surface-3 ${over === "screen" ? "border-accent ring-2 ring-accent" : "border-line"}`}
            draggable
            onDragStart={(event) => { event.stopPropagation(); onDragStart(event, { kind: "frame", frame: card.screen! }); }}
            onDragEnd={onDragEnd}
            {...zone("screen")}
          >
            <button type="button" className="mx-auto block" onClick={onOpen} aria-label={`Ouvrir l’écran ${card.name}`}>
              <Thumbnail model={model} screen={screen} width={112} maxHeight={120} />
            </button>
            <p className="truncate border-t border-line bg-surface px-2 py-1 text-[11px] text-ink-muted" title={card.screen_name ?? ""}>{card.screen_name}</p>
            <button type="button" className="nn-icon-btn absolute right-1 top-1 h-7 w-7 bg-surface opacity-0 shadow-sm group-hover:opacity-100 focus:opacity-100" aria-label="Remettre la maquette dans le tiroir" onClick={() => onUnplace(card.screen!)}>
              <Undo2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        ) : (
          <div
            className={`flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] border-dashed px-2 text-center text-[12px] ${over === "screen" ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong text-ink-subtle"}`}
            {...zone("screen")}
          >
            {picked ? (
              <button type="button" className="btn-soft btn-sm" onClick={() => onPlacePicked("screen")}>Déposer ici</button>
            ) : (
              <>Glissez la maquette {overlay ? "de la modale" : "de l’écran"}</>
            )}
          </div>
        )}

        {(card.states.length > 0 || card.screen) && (
          <div className={`rounded-lg ${over === "state" ? "bg-accent-soft ring-2 ring-accent" : ""}`} {...zone("state")}>
            <p className="flex items-center gap-1 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
              <Layers className="h-3 w-3" aria-hidden />
              États
            </p>
            <ul className="mt-1 space-y-1">
              {card.states.map((state) => (
                <StateRow key={state.frame} state={state} onDragStart={onDragStart} onDragEnd={onDragEnd} onRename={(name) => onRenameState(state.frame, name)} onUnplace={() => onUnplace(state.frame)} onOpen={() => onOpenState(state.frame)} />
              ))}
            </ul>
            {picked ? (
              <button type="button" className="mt-1 w-full rounded-md border-[1.5px] border-dashed border-accent px-2 py-1 text-[12px] font-medium text-accent" onClick={() => onPlacePicked("state")}>
                Déposer comme état
              </button>
            ) : (
              <p className="mt-1 rounded-md border-[1.5px] border-dashed border-line px-2 py-1 text-center text-[11px] text-ink-subtle">Glissez ici une variante : vide, erreur…</p>
            )}
          </div>
        )}

        {links}

        {/* After the states: appearing during a drag, it does not push the zone under the pointer. */}
        {card.screen && card.kind === "screen" && (
          card.alt ? (
            <div className={`flex items-center gap-1.5 rounded-md bg-surface-3 py-0.5 pl-2 pr-0.5 text-[12px] ${over === "alt" ? "ring-2 ring-accent" : ""}`} {...zone("alt")}
              draggable onDragStart={(event) => { event.stopPropagation(); onDragStart(event, { kind: "frame", frame: card.alt! }); }} onDragEnd={onDragEnd}>
              <MonitorSmartphone className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-ink" title={card.alt_name ?? ""}>Autre format : {card.alt_name}</span>
              <button type="button" className="nn-icon-btn h-6 w-6" aria-label="Retirer l’autre format" onClick={() => onUnplace(card.alt!)}><X className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
          ) : picked ? (
            <button type="button" className="w-full rounded-md border-[1.5px] border-dashed border-accent px-2 py-1 text-[12px] font-medium text-accent" onClick={() => onPlacePicked("alt")}>
              Déposer comme autre format
            </button>
          ) : dragging?.kind === "frame" ? (
            <p className={`rounded-md border-[1.5px] border-dashed px-2 py-1 text-center text-[11px] ${over === "alt" ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-ink-subtle"}`} {...zone("alt")}>
              Autre format (desktop / mobile)
            </p>
          ) : null
        )}

        {child === null ? (
          <button type="button" className="btn-ghost btn-sm min-h-[30px] w-full justify-start px-1.5 text-[12px]" onClick={() => setChild("")}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Carte enfant
          </button>
        ) : (
          <form
            className="flex gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              if (child.trim()) onAddChild(child.trim(), (data.get("kind") as TreeCardKind) || "screen");
              setChild(null);
            }}
          >
            <input autoFocus className="input-area h-8 min-w-0 flex-1 py-0 text-[12px]" placeholder="Nom" aria-label="Nom de la carte enfant" value={child} onChange={(event) => setChild(event.target.value)} onKeyDown={(event) => event.key === "Escape" && setChild(null)} />
            <select name="kind" aria-label="Type" className="input-area h-8 min-h-0 w-[78px] px-1 py-0 text-[12px]" defaultValue="screen">
              <option value="screen">Écran</option>
              <option value="modal">Modale</option>
              <option value="error">Erreur</option>
              <option value="success">Succès</option>
              <option value="info">Info</option>
            </select>
            <button type="submit" className="nn-icon-btn h-8 w-8" aria-label="Ajouter"><Check className="h-4 w-4" aria-hidden /></button>
          </form>
        )}
      </div>
    </article>
  );
}

function StateRow({ state, onDragStart, onDragEnd, onRename, onUnplace, onOpen }: {
  state: TreeCard["states"][number];
  onDragStart: (event: DragEvent, item: Dragged) => void;
  onDragEnd: () => void;
  onRename: (name: string) => void;
  onUnplace: () => void;
  onOpen: () => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <li
      className="group flex items-center gap-1 rounded-md bg-surface-3 py-0.5 pl-2 pr-0.5 text-[12px]"
      draggable
      onDragStart={(event) => { event.stopPropagation(); onDragStart(event, { kind: "frame", frame: state.frame }); }}
      onDragEnd={onDragEnd}
      title={`Maquette : ${state.frame_name}`}
    >
      {editing ? (
        <input
          autoFocus
          className="input-area h-6 min-w-0 flex-1 px-1.5 py-0 text-[12px]"
          defaultValue={state.name}
          aria-label="Nom de l’état"
          onBlur={(event) => {
            setEditing(false);
            if (event.target.value.trim() && event.target.value !== state.name) onRename(event.target.value.trim());
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur();
            if (event.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <button type="button" className="min-w-0 flex-1 truncate text-left font-medium text-ink" onClick={onOpen} onDoubleClick={() => setEditing(true)}>
          {state.name}
        </button>
      )}
      {state.scenario && <span className="chip-accent chip px-1.5 text-[10px]" title={`Montré en test dans le scénario « ${SCENARIO_LABELS[state.scenario]} »`}>{SCENARIO_LABELS[state.scenario]}</span>}
      <button type="button" className="nn-icon-btn h-6 w-6 opacity-60 group-hover:opacity-100" aria-label={`Renommer l’état ${state.name}`} onClick={() => setEditing(true)}>
        <span aria-hidden className="text-[11px]">Aa</span>
      </button>
      <button type="button" className="nn-icon-btn h-6 w-6 opacity-60 group-hover:opacity-100" aria-label={`Retirer l’état ${state.name}`} onClick={onUnplace}>
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </li>
  );
}

function Tray({ items, screenOfFrame, model, picked, suggested, busy, dragging, onPick, onDragStart, onDragEnd, onAccept, onAcceptAll, onDropBack }: {
  items: TreeTrayItem[];
  screenOfFrame: Map<string, Screen>;
  model: Model;
  picked: string | null;
  suggested: number;
  busy: string | null;
  dragging: Dragged | null;
  onPick: (frame: string) => void;
  onDragStart: (event: DragEvent, item: Dragged) => void;
  onDragEnd: () => void;
  onAccept: (item: TreeTrayItem) => void;
  onAcceptAll: () => void;
  onDropBack: (event: DragEvent) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <aside
      className={`flex min-h-0 flex-col border-t border-line bg-surface lg:w-[300px] lg:shrink-0 lg:border-l lg:border-t-0 ${over ? "ring-2 ring-inset ring-accent" : ""}`}
      aria-label="Maquettes à ranger"
      onDragOver={(event) => {
        if (dragging?.kind !== "frame") return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        onDropBack(event);
      }}
    >
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-bold text-ink">Maquettes à ranger <span className="font-normal text-ink-muted">({items.length})</span></h2>
        <p className="hint mt-0.5">Glissez une maquette sur une carte, ou cliquez-la puis « Déposer ici ».</p>
        {suggested > 0 && (
          <button type="button" className="btn-soft btn-sm mt-2 w-full" disabled={busy !== null} onClick={onAcceptAll}>
            {busy === "suggestions" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
            Ranger selon les suggestions ({suggested})
          </button>
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {items.length === 0 && (
          <li className="rounded-lg border-[1.5px] border-dashed border-line p-4 text-center text-[13px] text-ink-subtle">
            Toutes les maquettes sont rangées.
          </li>
        )}
        {items.map((item) => {
          const screen = screenOfFrame.get(item.frame);
          const active = picked === item.frame;
          return (
            <li
              key={item.frame}
              draggable
              onDragStart={(event) => onDragStart(event, { kind: "frame", frame: item.frame })}
              onDragEnd={onDragEnd}
              className={`flex cursor-grab gap-2.5 rounded-lg border p-2 active:cursor-grabbing ${active ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}
            >
              <button type="button" className="shrink-0 overflow-hidden rounded border border-line bg-surface-3" aria-pressed={active} aria-label={`Choisir ${item.name}`} onClick={() => onPick(item.frame)}>
                {screen ? <Thumbnail model={model} screen={screen} width={72} maxHeight={110} /> : <span className="block h-[110px] w-[72px]" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-ink" title={item.name}>{item.name}</p>
                {item.suggestion ? (
                  <div className="mt-1">
                    <p className="text-[12px] leading-snug text-ink-muted">
                      → {item.suggestion.card_name}
                      {item.suggestion.role === "state" ? <> · état « {item.suggestion.state} »</> : <> · écran</>}
                    </p>
                    <button type="button" className="btn-ghost btn-sm mt-1 min-h-[28px] px-2 text-[12px] text-accent" onClick={() => onAccept(item)}>
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      Ranger
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 text-[12px] text-ink-subtle">Pas de carte de ce nom.</p>
                )}
                {active && <p className="mt-1 text-[12px] font-medium text-accent-ink">Choisie : cliquez « Déposer ici » sur une carte.</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function MenuItem({ children, onClick, danger }: { children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-3 ${danger ? "text-danger-text" : "text-ink"}`}>
      {children}
    </button>
  );
}
