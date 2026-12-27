import { useRef, useState, type ReactNode } from "react";
import { NewFreeScreen } from "./NewFreeScreen";
import { ReimportDialog } from "./ReimportDialog";
import type { Refusals, ReimportDiff } from "../../lib/types";
import { ChevronDown, Component, Database, EyeOff, FileText, Image, Images, LayoutGrid, ListTree, PanelLeftClose, Search, SquarePlus, Trash2, Users } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview, Structure } from "../../lib/types";
import { importMessage, LibraryFiles } from "../LibraryFiles";
import { useToast } from "../Toasts";
import { AddMenu, acceptedFiles, droppedFiles, type AddEntry } from "../ui";

const FIGMA = ".json,application/json";
const IMAGES = ".png,.jpg,.jpeg,.webp,.gif,.svg,.zip,image/*,application/zip";
const MAPLINE = ".mapline,.json,application/json";
const DATA = ".csv,.json,text/csv,application/json";
const MARKDOWN = ".md,.markdown,text/markdown";

/** From how many screens the list can be searched. */
const SEARCH_FROM = 10;
/** Without capitals or accents: « demande » finds « Détail d'une Demande ». */
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Colonne de gauche : les écrans et un bouton « Ajouter » ; dessous, repliées, les sources importées. */
export function ScreensPanel({ project, structure, current, onPick, onFold, onChanged, onRemoved, onDropLink, onFree }: {
  project: ProjectOverview;
  structure: Structure;
  current: string | null;
  onPick: (screenId: string) => void;
  /** Folds the column, to leave the room to the preview. */
  onFold: () => void;
  onChanged: () => Promise<void>;
  /** Says what was removed, with « Annuler ». */
  onRemoved: (message: string) => Promise<void> | void;
  /** An element of the preview dropped on a screen: it leads there. */
  onDropLink?: (screenId: string) => void;
  /** A new free screen: opened to be composed. */
  onFree: (screenId: string) => Promise<void> | void;
}) {
  const [dropTarget, setDropTarget] = useState<string | null>(null);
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

  /** A bin: what it removes can be brought back from the message that follows. */
  const remove = async (key: string, message: string, task: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await task();
      await onChanged();
      await onRemoved(message);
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
  const entities = project.analysis?.entities ?? [];
  const mapline = project.mapline;
  const [newProfile, setNewProfile] = useState("");
  const saveProfiles = (profiles: { id?: string; name: string; start: string | null }[]) => run("profiles", () => api.updateProfiles(project.id, profiles));
  const addProfile = (name: string) => {
    if (!name.trim()) return;
    saveProfiles([...project.profiles, { name: name.trim(), start: null }]);
    setNewProfile("");
  };

  const importImages = (files: File[]) => run("images", () => api.uploadImages(project.id, files), files.length);
  const importMapline = ([file]: File[]) => run("mapline", () => api.uploadMapline(project.id, file));
  const importData = (files: File[]) => run("data", () => api.uploadData(project.id, files), files.length);
  const importSpecs = async (files: File[]) => {
    for (const file of files) await run("specs", () => api.uploadSpec(project.id, file));
  };
  const adding: AddEntry[][] = [
    [
      { label: "Écran libre", hint: "À composer, à la taille voulue", icon: <SquarePlus className="h-4 w-4" />, onPick: () => setCreating(true) },
      { label: "Maquettes Figma", hint: "Export .json ; un réimport se choisit", icon: <LayoutGrid className="h-4 w-4" />, files: { accept: FIGMA, multiple: true, folder: true, onFiles: (files) => void importFigma(files) } },
    ],
    [
      { label: mapline ? "Remplacer le projet Mapline" : "Projet Mapline", hint: "Les écrans prévus et les flows", icon: <ListTree className="h-4 w-4" />, files: { accept: MAPLINE, onFiles: (files) => void importMapline(files) } },
      { label: "Données fictives", hint: "Tableau .csv ou .json", icon: <Database className="h-4 w-4" />, files: { accept: DATA, multiple: true, onFiles: (files) => void importData(files) } },
      { label: "Images et rendus Figma", hint: ".png, .jpg, .svg, .zip", icon: <Image className="h-4 w-4" />, files: { accept: IMAGES, multiple: true, folder: true, onFiles: (files) => void importImages(files) } },
      { label: "Bibliothèque de composants", hint: "Leurs variantes et états (.json, .zip)", icon: <Component className="h-4 w-4" />, files: { accept: ".json,.zip,application/json,application/zip", multiple: true, folder: true, onFiles: (files) => void run("library", () => api.uploadLibrary(project.id, files), files.length) } },
    ],
    [
      { label: project.context ? "Remplacer le document de contexte" : "Document de contexte", hint: ".md, pour aider le chat", icon: <FileText className="h-4 w-4" />, files: { accept: MARKDOWN, onFiles: ([file]) => void run("context", () => api.uploadContext(project.id, file)) } },
      { label: "Specs", hint: ".md, rattachées aux écrans par leur titre", icon: <FileText className="h-4 w-4" />, files: { accept: MARKDOWN, multiple: true, onFiles: (files) => void importSpecs(files) } },
    ],
  ];
  /** Files dropped on the column: sorted by what they are. */
  const dropFiles = async (files: File[]) => {
    const kinds: [string, (files: File[]) => unknown, boolean][] = [[".mapline", importMapline, false], [".csv", importData, true], [IMAGES, importImages, true], [".json", importFigma, true]];
    let found = false;
    for (const [accept, task, several] of kinds) {
      const mine = acceptedFiles(files, accept);
      if (!mine.length) continue;
      found = true;
      await task(several ? mine : mine.slice(0, 1));
    }
    if (!found) toast("error", "Fichier non reconnu : passez par « Ajouter » pour dire ce que c’est.");
  };

  return (
    <nav
      aria-label="Écrans et données"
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
          <h2 className="flex-1 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Écrans · {screens.length}</h2>
          <button type="button" className="nn-icon-btn h-8 w-8" aria-expanded aria-label="Replier la colonne" title="Replier la colonne" onClick={onFold}>
            <PanelLeftClose className="h-4 w-4" aria-hidden />
          </button>
          <AddMenu groups={adding} busy={busy !== null && busy !== "hide"} note="Vous pouvez aussi déposer vos fichiers sur cette colonne." />
        </div>
        {creating && <NewFreeScreen projectId={project.id} onCreated={onFree} onClose={() => setCreating(false)} />}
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
          const tag = screen.kind === "deduced" ? "Sans maquette" : screen.kind === "figma_only" && structure.source === "mapline" ? "Hors arborescence" : null;
          const interactive = Object.values(screen.behavior_counts).some(Boolean);
          return (
            <div
              key={screen.id}
              className={`group relative rounded-lg ${dropTarget === screen.id ? "bg-accent-soft ring-2 ring-accent" : active ? "bg-accent-soft" : "hover:bg-surface-3"}`}
              onDragOver={(event) => {
                if (!onDropLink || !event.dataTransfer.types.includes("application/x-protolab-node")) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "link";
                setDropTarget(screen.id);
              }}
              onDragLeave={() => setDropTarget((value) => (value === screen.id ? null : value))}
              onDrop={(event) => {
                if (!event.dataTransfer.types.includes("application/x-protolab-node")) return;
                event.preventDefault();
                setDropTarget(null);
                onDropLink?.(screen.id);
              }}
            >
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onPick(screen.id)}
                className={`flex min-h-[40px] w-full items-center gap-2 px-2.5 py-2 text-left text-sm ${active ? "font-medium text-accent-ink" : "text-ink-body"}`}
                style={depth ? { paddingLeft: 10 + depth * 12 } : undefined}
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words" title={screen.name}>{screen.name}</span>
                  {tag && <span className={`block text-[11px] font-normal ${screen.kind === "deduced" ? "text-warning-text" : "text-ink-subtle"}`}>{tag}</span>}
                </span>
                {interactive && (
                  <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-ia" aria-hidden title="Interactif" />
                    <span className="sr-only">, interactif</span>
                  </>
                )}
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

      <div className="mt-auto flex flex-col border-t border-line pt-2">
        {(project.figma?.files.length ?? 0) > 0 && (
          <Drawer title="Maquettes Figma" icon={<LayoutGrid className="h-3.5 w-3.5" />} count={project.figma!.files.length}>
            <ul className="flex flex-col gap-1.5">
              {project.figma!.files.map((file) => (
                <li key={file.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                      {file.name}
                    </span>
                    <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label={`Retirer ${file.name}`} onClick={() => void remove("figma", `« ${file.name} » retiré, avec ses écrans.`, () => api.deleteFigma(project.id, file.id))}>
                      <Trash2 className="h-3 w-3" aria-hidden />
                    </button>
                  </div>
                  {file.pages.length > 1 && (
                    <select
                      aria-label={`Page de ${file.name}`}
                      className="input-area min-h-[32px] py-1 text-xs"
                      value={file.page_id ?? ""}
                      onChange={(event) => run("figma", () => api.choosePage(project.id, file.id, event.target.value))}
                    >
                      {file.pages.map((page) => (
                        <option key={page.id} value={page.id}>
                          {page.name} · {page.frames}
                        </option>
                      ))}
                    </select>
                  )}
                </li>
              ))}
            </ul>
            {project.figma_previous && (
              <button type="button" className="self-start text-left text-xs font-medium text-accent hover:underline" disabled={busy !== null}
                title="Échange les maquettes avec celles d’avant ; un second clic revient au réimport" onClick={() => void run("figma", () => api.revertFigma(project.id))}>
                Revenir aux maquettes d’avant le dernier import
              </button>
            )}
          </Drawer>
        )}
        {project.images.fills + project.images.renders + project.images.missing_count > 0 && (
          <Drawer title="Images" icon={<Images className="h-3.5 w-3.5" />} count={project.images.fills + project.images.renders} warning={project.images.missing_count}>
            {project.images.fills + project.images.renders > 0 && (
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="min-w-0 flex-1">
                  {plural(project.images.fills, "image", "images")} · {plural(project.images.renders, "rendu Figma", "rendus Figma")}
                </span>
                <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label="Retirer les images" onClick={() => void remove("images", "Images retirées.", () => api.deleteImages(project.id))}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
            )}
            {project.images.missing_count > 0 && (
              <p className="text-xs leading-snug text-warning-text">
                {plural(project.images.missing_count, "image de la maquette manque", "images de la maquette manquent")} : un gris les remplace. Ajoutez-les avec « Ajouter › Images et rendus Figma ».
              </p>
            )}
          </Drawer>
        )}
        {mapline && (
          <Drawer title="Arborescence Mapline" icon={<ListTree className="h-3.5 w-3.5" />}>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-ink" title={mapline.name}>
                {mapline.title || mapline.name}
              </span>
              <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label="Retirer l’arborescence Mapline" onClick={() => void remove("mapline", "Arborescence Mapline retirée.", () => api.deleteMapline(project.id))}>
                <Trash2 className="h-3 w-3" aria-hidden />
              </button>
            </div>
            {mapline.sitemaps.length > 1 && (
              <select
                aria-label="Arborescence utilisée"
                className="input-area min-h-[32px] py-1 text-xs"
                value={mapline.sitemap_id ?? ""}
                onChange={(event) => run("mapline", () => api.chooseMapline(project.id, { sitemap_id: event.target.value }))}
              >
                {mapline.sitemaps.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.screens}
                  </option>
                ))}
              </select>
            )}
            <p className="text-xs text-ink-muted">
              {plural(mapline.screens, "écran prévu", "écrans prévus")} · {mapline.with_mockup} maquetté{mapline.with_mockup > 1 ? "s" : ""}
            </p>
            {mapline.flows.length > 0 && (
              <fieldset className="flex flex-col gap-1">
                <legend className="pb-1 text-xs text-ink-subtle">Flows, facultatifs : ils ajoutent le parcours et ses conditions</legend>
                {mapline.flows.map((flow) => (
                  <label key={flow.id} className={`flex items-center gap-2 text-xs ${flow.linked ? "text-ink-body" : "text-ink-subtle"}`} title={flow.linked ? undefined : "Aucune carte de ce flow n’est liée à un écran de l’arborescence."}>
                    <input
                      type="checkbox"
                      checked={flow.used}
                      disabled={!flow.linked || busy === "mapline"}
                      onChange={(event) => {
                        const used = mapline.flows.filter((item) => (item.id === flow.id ? event.target.checked : item.used)).map((item) => item.id);
                        run("mapline", () => api.chooseMapline(project.id, { flows: used }));
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate">{flow.name}</span>
                    <span className="text-ink-subtle">{flow.linked}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </Drawer>
        )}
        {entities.length > 0 && (
          <Drawer title="Données" icon={<Database className="h-3.5 w-3.5" />} count={entities.length}>
            {entities.map((entity) => (
              <div key={entity.name} className="flex items-center gap-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate text-ink">{entity.label}</span>
                <span className="text-xs text-ink-subtle">{entity.records}</span>
                <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label={`Supprimer les données ${entity.label}`} onClick={() => void remove("data", `Données « ${entity.label} » supprimées.`, () => api.deleteData(project.id, entity.name))}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
            ))}
          </Drawer>
        )}
        <Drawer title="Profils de test" icon={<Users className="h-3.5 w-3.5" />} count={project.profiles.length}>
          {project.profiles.map((profile, index) => (
            <div key={profile.id} className="flex flex-col gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[13px]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{profile.name}</span>
                <button
                  type="button"
                  className="nn-icon-btn h-7 w-7 hover:text-danger-text"
                  aria-label={`Supprimer le profil ${profile.name}`}
                  onClick={() => void remove("profiles", `Profil « ${profile.name} » supprimé.`, () => api.updateProfiles(project.id, project.profiles.filter((_, other) => other !== index)))}
                >
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
              <select
                aria-label={`Écran de départ de ${profile.name}`}
                className="input-area min-h-[30px] py-0.5 text-xs"
                value={profile.start ?? ""}
                onChange={(event) => saveProfiles(project.profiles.map((item, other) => (other === index ? { ...item, start: event.target.value || null } : item)))}
              >
                <option value="">Départ : écran par défaut</option>
                {screens.map((screen) => (
                  <option key={screen.id} value={screen.id}>
                    Départ : {screen.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
          {project.suggested_profiles.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {project.suggested_profiles.map((name) => (
                <button key={name} type="button" className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-body hover:bg-surface-3" onClick={() => addProfile(name)}>
                  + {name}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              addProfile(newProfile);
            }}
          >
            <label htmlFor="new-profile" className="sr-only">
              Nom du profil
            </label>
            <input id="new-profile" className="input-area min-h-[32px] flex-1 py-1 text-xs" placeholder="Ex. : Manager" value={newProfile} onChange={(event) => setNewProfile(event.target.value)} />
            <button type="submit" className="btn-soft btn-sm min-h-[32px]" disabled={!newProfile.trim() || busy === "profiles"}>
              Ajouter
            </button>
          </form>
          <p className="text-[11px] leading-snug text-ink-subtle">Au test, chaque profil commence sur son écran et ne voit que ce qui lui est destiné. Au chat : « visible seulement pour le manager ».</p>
        </Drawer>
        {(project.context || project.specs.length > 0) && (
          <Drawer title="Documents" icon={<FileText className="h-3.5 w-3.5" />} count={project.specs.length + (project.context ? 1 : 0)}>
            {project.context && (
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="min-w-0 flex-1 truncate" title={project.context.name}>{project.context.name}</span>
                <span className="text-ink-subtle">contexte</span>
                <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label="Retirer le document de contexte" onClick={() => void remove("context", "Document de contexte retiré.", () => api.deleteContext(project.id))}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
            )}
            {project.specs.map((spec) => (
              <div key={spec.id} className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="min-w-0 flex-1 truncate" title={spec.screen ? `Rattachée à ${spec.screen}` : "Pas rattachée"}>
                  {spec.name}
                </span>
                <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label={`Retirer ${spec.name}`} onClick={() => void remove("specs", `« ${spec.name} » retirée.`, () => api.deleteSpec(project.id, spec.id))}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
            ))}
          </Drawer>
        )}
        {project.library && project.library.files.length > 0 && (
          <Drawer title="Bibliothèque" icon={<Component className="h-3.5 w-3.5" />} count={project.library.files.length}>
            <LibraryFiles
              library={project.library}
              onRemove={(fileId) => void remove("library", "Fichier de bibliothèque retiré.", () => api.deleteLibraryFile(project.id, fileId))}
              onRemoveAll={() => void remove("library", "Bibliothèque retirée.", () => api.deleteLibrary(project.id))}
            />
          </Drawer>
        )}
      </div>
    </nav>
  );
}

/** A source of the project, folded: its name and how many there are, its files once opened. */
function Drawer({ title, icon, count, warning = 0, children }: { title: string; icon: ReactNode; count?: number; warning?: number; children: ReactNode }) {
  return (
    <details className="group/drawer">
      <summary className="flex min-h-[36px] cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-[13px] text-ink-muted hover:bg-surface-3 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="text-ink-subtle" aria-hidden>{icon}</span>
        <span className="flex-1">{title}</span>
        {warning > 0 && <span className="chip chip-warning px-1.5 py-0 text-[11px]" title={plural(warning, "image manquante", "images manquantes")}>{warning}</span>}
        {count !== undefined && count > 0 && <span className="text-xs text-ink-subtle">{count}</span>}
        <ChevronDown className="h-3.5 w-3.5 text-ink-subtle transition group-open/drawer:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-2 px-2 pb-3 pt-1">{children}</div>
    </details>
  );
}
