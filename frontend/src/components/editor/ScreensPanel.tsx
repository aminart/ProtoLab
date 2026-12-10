import { useState } from "react";
import { ChevronDown, Component, Database, EyeOff, FileText, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { ProjectOverview, Structure } from "../../lib/types";
import { importMessage, LibraryFiles } from "../LibraryFiles";
import { useToast } from "../Toasts";
import { FileDrop } from "../ui";

/** Colonne de gauche : les écrans, les données, et les sources facultatives. */
export function ScreensPanel({ project, structure, current, onPick, onChanged, onLibraries }: {
  project: ProjectOverview;
  structure: Structure;
  current: string | null;
  onPick: (screenId: string) => void;
  onChanged: () => Promise<void>;
  onLibraries: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);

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

  return (
    <nav aria-label="Écrans et données" className="flex flex-col gap-5 overflow-y-auto p-3">
      <section className="flex flex-col gap-1">
        <h2 className="px-2 pb-1 text-xs font-bold uppercase tracking-[.04em] text-ink-subtle">Écrans · {screens.length}</h2>
        {screens.map((screen) => {
          const active = screen.id === current;
          const interactive = Object.values(screen.behavior_counts).some(Boolean);
          return (
            <div key={screen.id} className={`group flex items-center gap-1 rounded-lg ${active ? "bg-accent-soft" : "hover:bg-surface-3"}`}>
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onPick(screen.id)}
                className={`flex min-h-[40px] min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm ${active ? "font-medium text-accent-ink" : "text-ink-body"}`}
              >
                <span className="min-w-0 flex-1 truncate" title={screen.name}>
                  {screen.name}
                </span>
                {screen.kind === "deduced" && <span className="chip chip-warning px-2 py-0 text-[11px]">Sans maquette</span>}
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
        <div className="pt-2">
          <FileDrop
            accept=".json,application/json"
            multiple
            folder
            compact
            label="Ajouter des écrans (JSON Figma)"
            busy={busy === "figma"}
            onFiles={(files) => run("figma", () => api.uploadFigma(project.id, files), files.length)}
          />
        </div>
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
                <p className="text-[11px] leading-snug text-ink-subtle">Son diagramme Mermaid ajoute les écrans prévus mais pas encore maquettés.</p>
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
