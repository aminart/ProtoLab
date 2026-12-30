import { useRef, useState } from "react";
import { NewFreeScreen } from "./NewFreeScreen";
import { ReimportDialog } from "./ReimportDialog";
import type { Refusals, ReimportDiff } from "../../lib/types";
import { Cable, Component, Database, EyeOff, FileText, Image, LayoutGrid, ListTree, Network, Search, SquarePlus } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview, Structure } from "../../lib/types";
import { importMessage } from "../LibraryFiles";
import { useToast } from "../Toasts";
import { ignoredMessage, importLibraries, importRest, sortFiles } from "../../lib/importFolder";
import { AddMenu, droppedFiles, type AddEntry } from "../ui";

const FIGMA = ".json,.zip,.png,.jpg,.jpeg,.webp,.gif,.svg,.woff2,.woff,.ttf,.otf,application/json";
const IMAGES = ".png,.jpg,.jpeg,.webp,.gif,.svg,.zip,image/*,application/zip";
const MAPLINE = ".mapline,.json,application/json";
const DATA = ".csv,.json,text/csv,application/json";
const MARKDOWN = ".md,.markdown,text/markdown";

/** From how many screens the list can be searched. */
const SEARCH_FROM = 10;
/** Without capitals or accents: « demande » finds « Détail d'une Demande ». */
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Colonne de gauche : les écrans, un bouton « + » pour en créer ou en importer, et l'arbre. */
export function ScreensPanel({ project, structure, current, todo, onPick, onTree, onLinks, onChanged, linkOver, llmReady, onFree, onAdded }: {
  project: ProjectOverview;
  structure: Structure;
  current: string | null;
  onPick: (screenId: string) => void;
  /** What is left to fix before a test, shown in the tree. */
  todo: number;
  onTree: () => void;
  /** All the screens side by side, with the arrows between them. */
  onLinks: () => void;
  onChanged: () => Promise<void>;
  /** The screen under the arrow pulled from an element of the preview (CanvasLayer reads « data-link-screen »). */
  linkOver: string | null;
  llmReady: boolean;
  /** A new free screen: opened to be composed. */
  onFree: (screenId: string) => Promise<void> | void;
  /** New mockups came: their links can be offered. */
  onAdded: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [fileOver, setFileOver] = useState(false);
  const leaving = useRef<number | null>(null);
  const [reimport, setReimport] = useState<{ files: File[]; diff: ReimportDiff; keep: Record<number, boolean> } | null>(null);

  /** A new export: first what it changes, then applied once validated. */
  const importFigma = async (files: File[]) => {
    setBusy("figma");
    try {
      const diff = await api.previewFigma(project.id, files);
      if (diff.first_import) {
        setBusy(null);
        return run("figma", () => api.uploadFigma(project.id, files), files.length);
      }
      // Only new screens: nothing to choose.
      if (diff.added.length && !diff.modified.length && !diff.removed.length && !diff.conflicts.length) {
        await run("figma", () => api.uploadFigma(project.id, files), files.length);
        return onAdded();
      }
      setReimport({ files, diff, keep: {} });
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const applyReimport = async (refused: Refusals) => {
    if (!reimport) return;
    const { files, diff, keep } = reimport;
    await run("figma", async () => {
      const result = await api.uploadFigma(project.id, files, refused);
      // « Prendre Figma » : the change made in ProtoLab is dropped for that property.
      const taken = diff.conflicts.filter((_, index) => keep[index] === false);
      const byKey = new Map<string, typeof taken>();
      for (const conflict of taken) byKey.set(conflict.key, [...(byKey.get(conflict.key) ?? []), conflict]);
      if (byKey.size) {
        const view = await api.components(project.id);
        for (const [key, items] of byKey) {
          const rest = { ...(view.items.find((item) => item.key === key)?.states.find((row) => row.id === "rest")?.style ?? {}) };
          for (const conflict of items) {
            const layer = { ...(rest[conflict.path] ?? {}) };
            delete layer[conflict.prop];
            if (Object.keys(layer).length) rest[conflict.path] = layer;
            else delete rest[conflict.path];
          }
          await api.updateComponent(project.id, key, { states: { rest: { style: rest } } });
        }
      }
      return result;
    }, files.length);
    setReimport(null);
    if (diff.added.some((item) => refused[item.frame] !== "all")) onAdded();
  };

  const run = async (key: string, task: () => Promise<{ import_errors?: { file: string; message: string }[]; imported?: number } | unknown>, count?: number) => {
    setBusy(key);
    try {
      const result = (await task()) as { import_errors?: { file: string; message: string }[]; imported?: number } | undefined;
      await onChanged();
      if (count !== undefined) {
        const message = importMessage(result?.imported ?? count, result?.import_errors);
        toast(message.tone, message.text);
      }
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const screens = structure.screens.filter((screen) => !screen.excluded);
  const [query, setQuery] = useState("");
  const searchable = screens.length >= SEARCH_FROM;
  const words = searchable ? plain(query).split(/\s+/).filter(Boolean) : [];
  const found = words.length ? screens.filter((screen) => words.every((word) => plain(screen.name).includes(word))) : screens;
  const hidden = structure.screens.filter((screen) => screen.excluded);
  const mapline = project.mapline;

  const importImages = (files: File[]) => run("images", () => api.uploadImages(project.id, files), files.length);
  const importMapline = ([file]: File[]) => run("mapline", () => api.uploadMapline(project.id, file));
  const importData = (files: File[]) => run("data", () => api.uploadData(project.id, files), files.length);
  const importSpecs = async (files: File[]) => {
    for (const file of files) await run("specs", () => api.uploadSpec(project.id, file));
  };
  const adding: AddEntry[][] = [
    [
      { label: "Nouvel écran", hint: "Vide, à la taille voulue", icon: <SquarePlus className="h-4 w-4" />, onPick: () => setCreating(true) },
      { label: "Maquettes Figma", hint: "Dossier ou fichiers ; un réimport se choisit", icon: <LayoutGrid className="h-4 w-4" />, files: { accept: FIGMA, multiple: true, folder: true, onFiles: (files) => void dropFiles(files) } },
    ],
    [
      { label: mapline ? "Remplacer le projet Mapline" : "Projet Mapline", hint: "Les écrans prévus et leurs liens", icon: <ListTree className="h-4 w-4" />, files: { accept: MAPLINE, onFiles: (files) => void importMapline(files) } },
      { label: "Données fictives", hint: "Tableau .csv ou .json", icon: <Database className="h-4 w-4" />, files: { accept: DATA, multiple: true, onFiles: (files) => void importData(files) } },
      { label: "Images et rendus Figma", hint: ".png, .jpg, .svg, .zip", icon: <Image className="h-4 w-4" />, files: { accept: IMAGES, multiple: true, folder: true, onFiles: (files) => void importImages(files) } },
      { label: "Bibliothèque de composants", hint: "Leurs variantes et états (.json, .zip)", icon: <Component className="h-4 w-4" />, files: { accept: ".json,.zip,application/json,application/zip", multiple: true, folder: true, onFiles: (files) => void run("library", () => api.uploadLibrary(project.id, files), files.length) } },
    ],
    [
      { label: project.context ? "Remplacer le document de contexte" : "Document de contexte", hint: ".md, pour aider le chat", icon: <FileText className="h-4 w-4" />, files: { accept: MARKDOWN, onFiles: ([file]) => void run("context", () => api.uploadContext(project.id, file)) } },
      { label: "Specs", hint: ".md, rattachées aux écrans par leur titre", icon: <FileText className="h-4 w-4" />, files: { accept: MARKDOWN, multiple: true, onFiles: (files) => void importSpecs(files) } },
    ],
  ];
  /** A folder or files, dropped or chosen: sorted by what they are. The screens come last, as they can ask what to take. */
  const dropFiles = async (files: File[]) => {
    setBusy("folder");
    try {
      const sorted = await sortFiles(files);
      await importLibraries(project.id, sorted);
      await importRest(project.id, sorted);
      const left = ignoredMessage(sorted.ignored);
      if (left) toast("info", left);
      const { figma, ...others } = sorted.files;
      if (Object.values(others).some((list) => list.length)) await onChanged();
      if (figma.length) await importFigma(figma);
      else if (!left) toast("success", "Dossier importé.");
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <nav
      aria-label="Écrans"
      className={`flex min-h-full flex-col gap-4 p-3 ${fileOver ? "bg-accent-soft ring-2 ring-inset ring-accent" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setFileOver(true);
        // « dragleave » also fires between children: the frame goes when the files stop moving here.
        if (leaving.current) window.clearTimeout(leaving.current);
        leaving.current = window.setTimeout(() => setFileOver(false), 200);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setFileOver(false);
        if (!busy) void droppedFiles(event.dataTransfer).then(dropFiles);
      }}
    >
      {reimport && (
        <ReimportDialog
          diff={reimport.diff}
          keep={reimport.keep}
          busy={busy === "figma"}
          onKeep={(index, value) => setReimport({ ...reimport, keep: { ...reimport.keep, [index]: value } })}
          onCancel={() => setReimport(null)}
          onApply={(refused) => void applyReimport(refused)}
        />
      )}
      <section className="flex flex-col gap-1">
        <div className="flex items-center gap-1 pb-1 pl-2">
          <h2 className="flex-1 text-[15px] font-bold text-ink">Écrans</h2>
          <AddMenu compact groups={adding} busy={busy !== null && busy !== "hide"} note="Vous pouvez aussi déposer vos fichiers sur cette colonne." />
        </div>
        {creating && <NewFreeScreen projectId={project.id} llmReady={llmReady} onCreated={onFree} onClose={() => setCreating(false)} />}
        {searchable && (
          <label className="relative mb-1 block">
            <span className="sr-only">Chercher un écran</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" aria-hidden />
            <input type="search" className="input-area min-h-[36px] w-full py-1 pl-8 text-[13px]" placeholder="Chercher un écran" value={query} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && found[0]) onPick(found[0].id);
                if (event.key === "Escape") setQuery("");
              }} />
          </label>
        )}
        {words.length > 0 && !found.length && <p className="px-2 py-1 text-[13px] text-ink-muted" role="status">Aucun écran de ce nom.</p>}
        {found.map((screen) => {
          const active = screen.id === current;
          const depth = words.length ? 0 : Math.min(screen.mapline?.depth ?? 0, 4);
          const planned = screen.kind === "deduced";
          return (
            <div
              key={screen.id}
              className={`group relative rounded-lg ${linkOver === screen.id ? "bg-accent-soft ring-2 ring-accent" : active ? "bg-accent-soft" : "hover:bg-surface-3"}`}
              data-link-screen={active ? undefined : screen.id}
            >
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onPick(screen.id)}
                className={`flex min-h-[40px] w-full items-center gap-2 px-2.5 py-2 text-left text-sm ${active ? "font-medium text-accent-ink" : "text-ink-body"}`}
                style={depth ? { paddingLeft: 10 + depth * 12 } : undefined}
              >
                <span className={`line-clamp-2 min-w-0 flex-1 break-words ${planned && !active ? "text-ink-subtle" : ""}`} title={planned ? `${screen.name} : pas encore de maquette` : screen.name}>
                  {screen.name}
                  {planned && <span className="sr-only">, sans maquette</span>}
                </span>
              </button>
              <button
                type="button"
                className="nn-icon-btn absolute right-1 top-1.5 h-7 w-7 bg-surface opacity-0 shadow-sm focus:opacity-100 group-hover:opacity-100"
                aria-label={`Masquer ${screen.name}`}
                title="Masquer du prototype"
                onClick={() => run("hide", () => api.updateScreen(project.id, screen.id, { excluded: true }))}
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          );
        })}
        {hidden.length > 0 && (
          <details className="px-2 pt-1 text-xs text-ink-subtle">
            <summary className="cursor-pointer">{plural(hidden.length, "écran masqué", "écrans masqués")}</summary>
            <ul className="mt-1 flex flex-col gap-1">
              {hidden.map((screen) => (
                <li key={screen.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{screen.name}</span>
                  <button type="button" className="font-medium text-accent hover:underline" onClick={() => run("hide", () => api.updateScreen(project.id, screen.id, { excluded: false }))}>
                    Afficher
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <button type="button" className="flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-left text-sm font-medium text-accent hover:bg-surface-3" onClick={onLinks}>
        <Cable className="h-4 w-4" aria-hidden />
        Relier les écrans
      </button>
      <button type="button" className="-mt-2 flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-left text-sm font-medium text-accent hover:bg-surface-3" onClick={onTree}>
        <Network className="h-4 w-4" aria-hidden />
        Plan des écrans
        {todo > 0 && <span className="chip chip-warning px-2 py-0" title={plural(todo, "point à corriger", "points à corriger")}>{todo}<span className="sr-only"> à corriger</span></span>}
      </button>
    </nav>
  );
}
