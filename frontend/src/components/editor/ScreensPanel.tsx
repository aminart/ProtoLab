import { useState } from "react";
import { GettingStarted, type Step } from "./GettingStarted";
import { NewFreeScreen } from "./NewFreeScreen";
import { ReimportDialog } from "./ReimportDialog";
import type { Refusals, ReimportDiff } from "../../lib/types";
import { Users } from "lucide-react";
import { ChevronDown, Component, Database, EyeOff, FileText, Image, LayoutGrid, ListTree, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview, Structure } from "../../lib/types";
import { importMessage, LibraryFiles } from "../LibraryFiles";
import { useToast } from "../Toasts";
import { FileDrop } from "../ui";

/** Colonne de gauche : les écrans, les données, et les sources facultatives. */
export function ScreensPanel({ project, structure, current, overview, onOverview, onPick, onChanged, onLibraries, onDropLink, onFree, steps }: {
  project: ProjectOverview;
  structure: Structure;
  current: string | null;
  overview: boolean;
  onOverview: () => void;
  onPick: (screenId: string) => void;
  onChanged: () => Promise<void>;
  onLibraries: () => void;
  /** An element of the preview dropped on a screen: it leads there. */
  onDropLink?: (screenId: string) => void;
  /** A new free screen: opened to be composed. */
  onFree: (screenId: string) => Promise<void> | void;
  steps?: Step[];
}) {
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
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

  const screens = structure.screens.filter((screen) => !screen.excluded);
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

  return (
    <nav aria-label="Écrans et données" className="flex flex-col gap-5 overflow-y-auto p-3">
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
      {steps && <GettingStarted projectId={project.id} steps={steps} />}
      <section className="flex flex-col gap-1">
        <button
          type="button"
          aria-current={overview ? "true" : undefined}
          onClick={onOverview}
          className={`mb-2 flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-sm ${overview ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-body hover:bg-surface-3"}`}
        >
          <LayoutGrid className="h-4 w-4" aria-hidden />
          Vue d’ensemble
        </button>
        <h2 className="px-2 pb-1 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Écrans · {screens.length}</h2>
        {screens.map((screen) => {
          const active = screen.id === current && !overview;
          const depth = Math.min(screen.mapline?.depth ?? 0, 4);
          const interactive = Object.values(screen.behavior_counts).some(Boolean);
          return (
            <div
              key={screen.id}
              className={`group flex items-center gap-1 rounded-lg ${dropTarget === screen.id ? "bg-accent-soft ring-2 ring-accent" : active ? "bg-accent-soft" : "hover:bg-surface-3"}`}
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
                className={`flex min-h-[40px] min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm ${active ? "font-medium text-accent-ink" : "text-ink-body"}`}
                style={depth ? { paddingLeft: 10 + depth * 12 } : undefined}
              >
                <span className="line-clamp-2 min-w-0 flex-1 break-words" title={screen.name}>
                  {screen.name}
                </span>
                {screen.kind === "deduced" && <span className="chip chip-warning shrink-0 px-2 py-0 text-[11px]">Sans maquette</span>}
                {screen.kind === "figma_only" && structure.source === "mapline" && <span className="chip shrink-0 px-2 py-0 text-[11px]">Hors arbo.</span>}
                {interactive && (
                  <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-ia" aria-hidden title="Interactif" />
                    <span className="sr-only">, interactif</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className="nn-icon-btn mr-1 h-7 w-7 opacity-0 focus:opacity-100 group-hover:opacity-100"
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
        <div className="flex flex-col gap-2 pt-2">
          <NewFreeScreen projectId={project.id} onCreated={onFree} />
          <FileDrop
            accept=".json,application/json"
            multiple
            folder
            compact
            label="Ajouter des maquettes (export Figma .json)"
            busy={busy === "figma"}
            onFiles={(files) => void importFigma(files)}
          />
        </div>
        {project.figma_previous && (
          <button type="button" className="self-start px-2 pt-1 text-left text-xs font-medium text-accent hover:underline" disabled={busy !== null}
            title="Échange les maquettes avec celles d’avant ; un second clic revient au réimport" onClick={() => void run("figma", () => api.revertFigma(project.id))}>
            Revenir aux maquettes d’avant le dernier import
          </button>
        )}
        {(project.figma?.files.length ?? 0) > 0 && (
          <details className="px-2 pt-1 text-xs text-ink-subtle">
            <summary className="cursor-pointer">{plural(project.figma!.files.length, "export Figma", "exports Figma")}</summary>
            <ul className="mt-1 flex flex-col gap-1.5">
              {project.figma!.files.map((file) => (
                <li key={file.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                      {file.name}
                    </span>
                    <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label={`Retirer ${file.name}`} onClick={() => run("figma", () => api.deleteFigma(project.id, file.id))}>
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
          </details>
        )}
      </section>

      {(project.figma?.files.length ?? 0) > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-1.5 px-2 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">
            <Image className="h-3.5 w-3.5" aria-hidden />
            Images
          </h2>
          {project.images.fills + project.images.renders > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-ink-muted">
              <span className="min-w-0 flex-1">
                {plural(project.images.fills, "image", "images")} · {plural(project.images.renders, "rendu Figma", "rendus Figma")}
              </span>
              <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label="Retirer les images" onClick={() => run("images", () => api.deleteImages(project.id))}>
                <Trash2 className="h-3 w-3" aria-hidden />
              </button>
            </div>
          )}
          {project.images.missing_count > 0 && (
            <p className="px-2 text-[11px] leading-snug text-warning-text">
              {plural(project.images.missing_count, "image de la maquette manque", "images de la maquette manquent")} : un gris les remplace.
            </p>
          )}
          <FileDrop
            accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.zip,image/*,application/zip"
            multiple
            folder
            compact
            label="Images, rendus (.png, .zip)"
            busy={busy === "images"}
            onFiles={(files) => run("images", () => api.uploadImages(project.id, files), files.length)}
          />
          <p className="px-2 text-[11px] leading-snug text-ink-subtle">Les images des maquettes (nommées d’après leur référence Figma) et les rendus des écrans par Figma, pour comparer. Votre script peut les fournir.</p>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-1.5 px-2 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">
          <ListTree className="h-3.5 w-3.5" aria-hidden />
          Arborescence
        </h2>
        {mapline ? (
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-ink" title={mapline.name}>
                {mapline.title || mapline.name}
              </span>
              <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label="Retirer l’arborescence Mapline" onClick={() => run("mapline", () => api.deleteMapline(project.id))}>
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
          </div>
        ) : (
          <p className="px-2 text-[11px] leading-snug text-ink-subtle">Importez le projet Mapline : son arborescence liste les écrans prévus, et la vue d’ensemble signale ceux qui n’ont pas de maquette.</p>
        )}
        <FileDrop
          accept=".mapline,.json,application/json"
          compact
          label={mapline ? "Remplacer (.mapline)" : "Projet Mapline (.mapline)"}
          busy={busy === "mapline"}
          onFiles={([file]) => run("mapline", () => api.uploadMapline(project.id, file))}
        />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-1.5 px-2 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">
          <Database className="h-3.5 w-3.5" aria-hidden />
          Données
        </h2>
        {entities.map((entity) => (
          <div key={entity.name} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate text-ink">{entity.label}</span>
            <span className="text-xs text-ink-subtle">{entity.records}</span>
            <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label={`Supprimer les données ${entity.label}`} onClick={() => run("data", () => api.deleteData(project.id, entity.name))}>
              <Trash2 className="h-3 w-3" aria-hidden />
            </button>
          </div>
        ))}
        <FileDrop
          accept=".csv,.json,text/csv,application/json"
          multiple
          compact
          label="Tableau (.csv, .json)"
          busy={busy === "data"}
          onFiles={(files) => run("data", () => api.uploadData(project.id, files), files.length)}
        />
        <p className="px-2 text-[11px] leading-snug text-ink-subtle">Ou demandez au chat : « génère 15 demandes réalistes ».</p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-1.5 px-2 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">
          <Users className="h-3.5 w-3.5" aria-hidden />
          Profils de test
        </h2>
        {project.profiles.map((profile, index) => (
          <div key={profile.id} className="flex flex-col gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{profile.name}</span>
              <button
                type="button"
                className="nn-icon-btn h-6 w-6 hover:text-danger-text"
                aria-label={`Supprimer le profil ${profile.name}`}
                onClick={() => saveProfiles(project.profiles.filter((_, other) => other !== index))}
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
          <div className="flex flex-wrap gap-1 px-1">
            {project.suggested_profiles.map((name) => (
              <button key={name} type="button" className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-body hover:bg-surface-3" onClick={() => addProfile(name)}>
                + {name}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-1.5 px-1"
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
        <p className="px-2 text-[11px] leading-snug text-ink-subtle">Au test, chaque profil commence sur son écran et ne voit que ce qui lui est destiné. Au chat : « visible seulement pour le manager ».</p>
      </section>

      <section className="flex flex-col gap-2">
        <button
          type="button"
          className="flex items-center gap-1.5 px-2 text-left text-xs font-bold uppercase tracking-[.04em] text-ink-subtle"
          aria-expanded={sourcesOpen}
          onClick={() => setSourcesOpen((value) => !value)}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden />
          <span className="flex-1">Sources facultatives</span>
          <ChevronDown className={`h-3.5 w-3.5 transition ${sourcesOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {sourcesOpen && (
          <div className="flex flex-col gap-3 px-1">
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Document de contexte</span>
              {project.context ? (
                <div className="flex items-center gap-2 text-xs text-ink-muted">
                  <span className="min-w-0 flex-1 truncate">{project.context.name}</span>
                  <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label="Retirer le document de contexte" onClick={() => run("context", () => api.deleteContext(project.id))}>
                    <Trash2 className="h-3 w-3" aria-hidden />
                  </button>
                </div>
              ) : (
                <p className="text-[11px] leading-snug text-ink-subtle">{mapline ? "Ses données servent au chat ; l’arborescence Mapline remplace son diagramme." : "Son diagramme Mermaid ajoute les écrans prévus mais pas encore maquettés."}</p>
              )}
              <FileDrop accept=".md,.markdown,text/markdown" compact label=".md" busy={busy === "context"} onFiles={([file]) => run("context", () => api.uploadContext(project.id, file))} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Specs</span>
              {project.specs.map((spec) => (
                <div key={spec.id} className="flex items-center gap-2 text-xs text-ink-muted">
                  <span className="min-w-0 flex-1 truncate" title={spec.screen ? `Rattachée à ${spec.screen}` : "Pas rattachée"}>
                    {spec.name}
                  </span>
                  <button type="button" className="nn-icon-btn h-6 w-6 hover:text-danger-text" aria-label={`Retirer ${spec.name}`} onClick={() => run("specs", () => api.deleteSpec(project.id, spec.id))}>
                    <Trash2 className="h-3 w-3" aria-hidden />
                  </button>
                </div>
              ))}
              <p className="text-[11px] leading-snug text-ink-subtle">Rattachées aux écrans par leur titre ; le chat s’en sert.</p>
              <FileDrop
                accept=".md,.markdown,text/markdown"
                multiple
                compact
                label=".md"
                busy={busy === "specs"}
                onFiles={async (files) => {
                  for (const file of files) await run("specs", () => api.uploadSpec(project.id, file));
                }}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                <Component className="h-3.5 w-3.5" aria-hidden />
                Bibliothèque du projet
              </span>
              {project.library && project.library.files.length > 0 && (
                <LibraryFiles
                  library={project.library}
                  onRemove={(fileId) => run("library", () => api.deleteLibraryFile(project.id, fileId))}
                  onRemoveAll={() => run("library", () => api.deleteLibrary(project.id))}
                />
              )}
              <p className="text-[11px] leading-snug text-ink-subtle">Ses variantes donnent les états des composants (erreur, survol, désactivé, coché).</p>
              <FileDrop
                accept=".json,.zip,application/json,application/zip"
                multiple
                folder
                compact
                label=".json, .zip"
                busy={busy === "library"}
                onFiles={(files) => run("library", () => api.uploadLibrary(project.id, files), files.length)}
              />
              <button type="button" className="self-start text-xs font-medium text-accent hover:underline" onClick={onLibraries}>
                {project.global_library ? "Design system global importé" : "Importer le design system global"}
              </button>
            </div>
          </div>
        )}
      </section>
    </nav>
  );
}
