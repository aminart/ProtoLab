/** Un dossier déposé tel quel : chaque fichier va au bon endroit, sans rien demander. */
import type { ImportError, ProjectOverview } from "./types";
import { api, fileLabel } from "./api";
import { plural } from "./files";

export type FileKind = "library" | "figma" | "images" | "mapline" | "data" | "fonts" | "documents";
export interface Sorted {
  files: Record<FileKind, File[]>;
  ignored: ImportError[];
}

const BY_NAME: [RegExp, FileKind][] = [[/\.(png|jpe?g|webp|gif|svg)$/i, "images"], [/\.mapline$/i, "mapline"], [/\.csv$/i, "data"], [/\.(woff2?|ttf|otf)$/i, "fonts"], [/\.(md|markdown)$/i, "documents"]];

/** What each file is: its name says it for an image or a table, the server reads the others. */
export async function sortFiles(given: File[]): Promise<Sorted> {
  const sorted: Sorted = { files: { library: [], figma: [], images: [], mapline: [], data: [], fonts: [], documents: [] }, ignored: [] };
  const toRead: File[] = [];
  for (const file of given) {
    if (file.name.startsWith(".")) continue;
    const kind = BY_NAME.find(([pattern]) => pattern.test(file.name))?.[1];
    if (kind) sorted.files[kind].push(file);
    else if (/\.(json|zip)$/i.test(file.name)) toRead.push(file);
    else sorted.ignored.push({ file: file.name, message: /\.fig$/i.test(file.name) ? "ProtoLab ne lit pas les fichiers .fig" : "type non pris en charge" });
  }
  if (toRead.length) {
    const { files } = await api.sortFolder(toRead);
    files.forEach(({ kinds, message }, index) => {
      if (!kinds.length) sorted.ignored.push({ file: toRead[index].name, message });
      for (const kind of kinds) sorted.files[kind].push(toRead[index]);
    });
  }
  return sorted;
}

/** A document on the whole app (its structure, its context), or the spec of one screen. */
export const isContext = (name: string, text: string): boolean =>
  /context|cadrage|brief/i.test(name) || /^(`{3,}|~{3,})\s*mermaid/m.test(text);

/** Everything but the screens, which can ask what to take from a new export. */
export async function importRest(projectId: string, { files, ignored }: Sorted): Promise<void> {
  const attempt = async (list: File[], task: () => Promise<{ import_errors?: ImportError[] } | unknown>) => {
    if (!list.length) return;
    try {
      ignored.push(...(((await task()) as { import_errors?: ImportError[] } | undefined)?.import_errors ?? []));
    } catch (error) {
      ignored.push({ file: list[0].name, message: (error as Error).message });
    }
  };
  await attempt(files.images, () => api.uploadImages(projectId, files.images));
  if (files.mapline.length) await attempt(files.mapline, () => api.uploadMapline(projectId, files.mapline[0]));
  await attempt(files.fonts, () => api.uploadFonts(projectId, files.fonts));
  await attempt(files.data, () => api.uploadData(projectId, files.data));
  for (const file of files.documents) {
    const about = isContext(file.name, await file.text());
    await attempt([file], () => (about ? api.uploadContext(projectId, file) : api.uploadSpec(projectId, file)));
  }
}

export async function importLibraries(projectId: string, { files, ignored }: Sorted): Promise<void> {
  if (!files.library.length) return;
  try {
    ignored.push(...(((await api.uploadLibrary(projectId, files.library)) as { import_errors?: ImportError[] }).import_errors ?? []));
  } catch (error) {
    ignored.push({ file: files.library[0].name, message: (error as Error).message });
  }
}

export const ignoredMessage = (ignored: ImportError[]): string | null =>
  ignored.length ? `${plural(ignored.length, "fichier laissé de côté", "fichiers laissés de côté")} : ${ignored.slice(0, 3).map((item) => `${item.file} (${item.message})`).join(", ")}${ignored.length > 3 ? "…" : ""}` : null;

/** The name of a project made from files: their folder, else the first export. */
export function nameOf(files: File[]): string {
  const [folder, ...rest] = fileLabel(files[0]).split("/");
  const export_ = files.find((file) => /\.json$/i.test(file.name)) ?? files[0];
  return ((rest.length ? folder : export_.name.replace(/\.[^.]+$/, "")).replace(/[-_]+/g, " ").trim() || "Nouveau projet").slice(0, 80);
}

/** The first import of a project, which becomes a prototype ready to try. Null when no screen was found. */
export async function importFirst(projectId: string | null, given: File[]): Promise<{ project: ProjectOverview | null; ignored: ImportError[] }> {
  const sorted = await sortFiles(given);
  if (!sorted.files.figma.length) {
    const { images, library } = sorted.files;
    const why = images.length ? "seulement des images" : library.length ? "seulement une bibliothèque de composants" : ignoredMessage(sorted.ignored) ?? "aucun fichier reconnu";
    throw new Error(`Aucun écran Figma trouvé (${why}). Exportez vos écrans avec le plugin Proto Export.`);
  }
  const created = projectId ? null : await api.createProject(nameOf(given));
  const id = projectId ?? created!.id;
  try {
    await importLibraries(id, sorted);
    const result = await api.uploadFigma(id, sorted.files.figma) as ProjectOverview & { import_errors?: ImportError[] };
    sorted.ignored.push(...(result.import_errors ?? []));
    await importRest(id, sorted);
    // The fields, the buttons and the lists are read in the mockups, as with the plugin.
    const project = result.direct || result.mapline || sorted.files.mapline.length ? result : await api.setDirect(id, true);
    return { project, ignored: sorted.ignored };
  } catch (error) {
    if (created) await api.deleteProject(id).catch(() => undefined);
    throw error;
  }
}
