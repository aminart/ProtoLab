import { useState, type ReactNode } from "react";
import { ChevronDown, CaseSensitive, Component, Database, FileText, Images, LayoutGrid, ListTree, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview, Structure } from "../../lib/types";
import { LibraryFiles } from "../LibraryFiles";
import { useToast } from "../Toasts";

interface Props {
  project: ProjectOverview;
  /** The fonts of the mockups found nowhere. */
  missingFonts?: string[];
  onChanged: () => Promise<void> | void;
  /** Says what was removed, with « Annuler ». */
  onRemoved: (message: string) => Promise<void> | void;
}

/** Runs a change of the project, then shows it. */
function useChanges({ onChanged, onRemoved }: Omit<Props, "project" | "missingFonts">) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, task: () => Promise<unknown>, removed?: string) => {
    setBusy(key);
    try {
      await task();
      await onChanged();
      if (removed) await onRemoved(removed);
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  /** A bin: what it removes can be brought back from the message that follows. */
  const remove = (key: string, message: string, task: () => Promise<unknown>) => run(key, task, message);
  return { busy, run, remove };
}

/** Les fichiers importés dans le projet : ce qu'ils contiennent, ce que l'on en utilise, et de quoi les retirer. */
export function SourcesPanel({ project, missingFonts = [], onChanged, onRemoved }: Props) {
  const { busy, run, remove } = useChanges({ onChanged, onRemoved });
  const entities = project.analysis?.entities ?? [];
  const mapline = project.mapline;
  const some = Boolean(project.figma?.files.length || project.images.fills + project.images.renders + project.images.missing_count || mapline || entities.length || project.context || project.specs.length || project.library?.files.length || project.fonts.length || missingFonts.length);
  return (
    <div className="flex flex-col">
      {!some && <p className="px-2 py-1 text-[13px] text-ink-muted">Rien d’importé pour l’instant : bouton « + » de la liste des écrans.</p>}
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
                {plural(project.images.missing_count, "image de la maquette manque", "images de la maquette manquent")} : un gris les remplace. Ajoutez-les avec « + › Images et rendus Figma ».
              </p>
            )}
          </Drawer>
        )}
        {project.fonts.length + missingFonts.length > 0 && (
          <Drawer title="Polices" icon={<CaseSensitive className="h-3.5 w-3.5" />} count={project.fonts.length} warning={missingFonts.length} warningTitle={plural(missingFonts.length, "police absente", "polices absentes")}>
            {project.fonts.map((font) => (
              <div key={font.id} className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="min-w-0 flex-1 truncate">{font.family}</span>
                <span className="text-ink-subtle">{font.weight === "100 900" ? "toutes graisses" : font.weight}{font.style === "italic" ? " italique" : ""}</span>
                <button type="button" className="nn-icon-btn h-7 w-7 hover:text-danger-text" aria-label={`Retirer ${font.family} ${font.weight}`} onClick={() => void remove("fonts", `Police « ${font.family} » retirée.`, () => api.deleteFont(project.id, font.id))}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </div>
            ))}
            {missingFonts.length > 0 && <p className="text-xs leading-snug text-warning-text">{`Absente${missingFonts.length > 1 ? "s" : ""}, donc remplacée${missingFonts.length > 1 ? "s" : ""} : ${missingFonts.join(", ")}.`}</p>}
            <label className="cursor-pointer self-start text-xs font-medium text-accent hover:underline">
              Ajouter des fichiers de police
              <input type="file" multiple accept=".woff2,.woff,.ttf,.otf,.zip" className="sr-only" onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                if (files.length) void run("fonts", () => api.uploadFonts(project.id, files));
              }} />
            </label>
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
  );
}

/** Les profils de test : chacun commence sur son écran et ne voit que ce qui lui est destiné. */
export function ProfilesPanel({ project, structure, onChanged, onRemoved }: Props & { structure: Structure }) {
  const { busy, run, remove } = useChanges({ onChanged, onRemoved });
  const screens = structure.screens.filter((screen) => !screen.excluded);
  const [newProfile, setNewProfile] = useState("");
  const saveProfiles = (profiles: { id?: string; name: string; start: string | null }[]) => run("profiles", () => api.updateProfiles(project.id, profiles));
  const addProfile = (name: string) => {
    if (!name.trim()) return;
    void saveProfiles([...project.profiles, { name: name.trim(), start: null }]);
    setNewProfile("");
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-bold text-ink">Profils de test</p>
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
    </div>
  );
}

/** A source of the project, folded: its name and how many there are, its files once opened. */
function Drawer({ title, icon, count, warning = 0, warningTitle, children }: { title: string; icon: ReactNode; count?: number; warning?: number; warningTitle?: string; children: ReactNode }) {
  return (
    <details className="group/drawer">
      <summary className="flex min-h-[36px] cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-[13px] text-ink-muted hover:bg-surface-3 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="text-ink-subtle" aria-hidden>{icon}</span>
        <span className="flex-1">{title}</span>
        {warning > 0 && <span className="chip chip-warning px-1.5 py-0 text-[11px]" title={warningTitle ?? plural(warning, "image manquante", "images manquantes")}>{warning}</span>}
        {count !== undefined && count > 0 && <span className="text-xs text-ink-subtle">{count}</span>}
        <ChevronDown className="h-3.5 w-3.5 text-ink-subtle transition group-open/drawer:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-2 px-2 pb-3 pt-1">{children}</div>
    </details>
  );
}
