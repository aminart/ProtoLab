import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api, fileLabel } from "../lib/api";
import { CODE, importedReact, readyFiles, replacedFiles } from "../lib/reactFiles";
import { plural } from "../lib/files";
import type { GlobalLibrary, SharedReact } from "../lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./Toasts";
import { importMessage, LibraryFiles } from "./LibraryFiles";
import { MissingImports } from "./MissingImports";
import { FileDrop, PageHead } from "./ui";

const ACCEPT = ".tsx,.jsx,.ts,.js,.mjs,.css,.json,.zip";
const isReact = (file: File) => CODE.test(file.name) || /\.css$/i.test(file.name);
/** Beside the components in a folder, but not of the design system. */
const isSetting = (file: File) => /(^|\/)(node_modules|\.[^/]+)\/|(^|\/)(package(-lock)?|tsconfig[^/]*|\.[^/]*)\.json$/i.test(fileLabel(file));

/** What the design system does, said the same way wherever it is opened. */
const PURPOSE = "Commun à tous vos projets. Ses composants se posent sur vos écrans ; ses couleurs et sa police habillent les blocs que vous ajoutez et les messages d’erreur. Vos maquettes gardent leur dessin.";

export function LibrariesPage() {
  return (
    <main className="mx-auto flex max-w-[1100px] flex-col gap-7 px-4 py-10 sm:px-7">
      <PageHead title="Design system" subtitle={PURPOSE} />
      <DesignSystem />
    </main>
  );
}

/** The same, among the components of a project. */
export function DesignSystemSheet({ onChanged }: { onChanged: () => void }) {
  return (
    <>
      <div>
        <h2 className="text-lg font-bold text-ink">Design system</h2>
        <p className="mt-1 max-w-[680px] text-sm leading-normal text-ink-muted">{PURPOSE}</p>
      </div>
      <DesignSystem onChanged={onChanged} />
    </>
  );
}

function DesignSystem({ onChanged }: { onChanged?: () => void }) {
  const toast = useToast();
  const [library, setLibrary] = useState<GlobalLibrary | null | undefined>(undefined);
  const [shared, setShared] = useState<SharedReact | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    Promise.all([api.globalLibrary().then(setLibrary), api.sharedReact().then(setShared)]).catch((error: Error) => toast("error", error.message));
  }, [toast]);

  /** Everything in one go: each file goes where it belongs, beside those already there. */
  const upload = async (chosen: File[]) => {
    setBusy(true);
    const withCode = chosen.some(isReact);
    const said: string[] = [];
    const failed: string[] = [];
    try {
      const forReact = withCode || (shared?.missing ?? []).some((item) => chosen.some((file) => item.name.endsWith(`/${file.name}`)));
      let readByReact: string[] = [];
      if (forReact) {
        try {
          const { files, unread } = await readyFiles(chosen, shared?.missing);
          const loaded = await api.addSharedReact(files);
          const paths = files.map((file) => file.path);
          readByReact = paths;
          setShared(loaded);
          said.push(importedReact(files.length, loaded.components.filter((component) => paths.includes(component.file)).length), replacedFiles(shared?.files.map((file) => file.path) ?? [], paths));
          if (unread) failed.push(unread);
        } catch (error) {
          failed.push((error as Error).message);
        }
      }
      const forFigma = chosen.filter((file) => /\.(json|zip)$/i.test(file.name) && !(withCode && isSetting(file)));
      // The data a component reads can also be a file of colours: taken when it is, not a mistake when it is not.
      const read = forFigma.filter((file) => readByReact.includes(fileLabel(file)));
      const coloured = await Promise.all(read.map(async (file) => /"(\$?value|valuesByMode)"/.test(await file.text())));
      const both = read.filter((_, index) => coloured[index]);
      for (const files of [forFigma.filter((file) => !read.includes(file)), both]) {
        if (!files.length) continue;
        try {
          const result = await api.uploadGlobalLibrary(files);
          const names = result.library.files.map((file) => file.name);
          setLibrary(result.library);
          said.push(importMessage(result.imported, files === both ? [] : result.import_errors, "Figma").text, replacedFiles(library?.files.map((file) => file.name) ?? [], files.map(fileLabel).filter((name) => names.includes(name))));
        } catch (error) {
          if (files !== both) failed.push((error as Error).message);
        }
      }
      const text = [...said, ...failed].filter(Boolean).join(" ");
      toast(failed.length ? "error" : "success", text || "Rien à importer dans ces fichiers.");
      onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const colors = (library?.tokens_list ?? []).filter((token) => token.type === "color");
  const figmaNames = [...new Set((library?.components_list ?? []).map((component) => component.name))];
  const others = (library?.tokens_list ?? []).filter((token) => token.type !== "color");

  return (
    <>
      <section className="card flex flex-col gap-4 p-6">
        <FileDrop accept={ACCEPT} multiple folder label="Déposez plusieurs fichiers à la fois, ou un dossier" busy={busy} onFiles={(files) => void upload(files)} />
        <ul className="flex max-w-[680px] flex-col gap-1 text-sm leading-normal text-ink-muted">
          <li><b className="font-medium text-ink">Composants React</b> : .tsx, .jsx, .ts, .js, .css. Ajoutez aussi les fichiers qu’ils utilisent.</li>
          <li><b className="font-medium text-ink">Figma</b> : la bibliothèque du plugin (Options › Bibliothèque), les couleurs et les polices (.json, .zip).</li>
        </ul>
        <p className="hint">Vous pouvez en ajouter plus tard : les fichiers déjà importés restent. Un fichier du même nom est remplacé.</p>
      </section>

      {shared && shared.files.length > 0 && <ReactFiles shared={shared} onShared={(next) => { setShared(next); onChanged?.(); }} />}

      {library && library.files.length > 0 && (
      <section className="card flex flex-col gap-4 p-6">
        <h2 className="text-[17px] font-bold text-ink">Figma</h2>
          <LibraryFiles
            library={library}
            onRemove={async (fileId) => {
              try {
                setLibrary(await api.deleteGlobalLibraryFile(fileId));
                onChanged?.();
              } catch (error) {
                toast("error", (error as Error).message);
              }
            }}
            onRemoveAll={() => setConfirm(true)}
          />
      </section>
      )}

      {colors.length > 0 && (
        <section className="card flex flex-col gap-4 p-6">
          <h2 className="text-[17px] font-bold text-ink">Couleurs{colors.length > 96 ? ` (96 sur ${colors.length})` : ""}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
            {colors.slice(0, 96).map((token) => (
              <div key={token.name} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                <span className="h-8 w-8 shrink-0 rounded-md border border-line" style={{ background: String(token.value) }} aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-ink" title={token.name}>
                    {token.name}
                  </span>
                  <span className="block text-xs text-ink-subtle">{String(token.value)}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="card flex flex-col gap-3 p-6">
          <h2 className="text-[17px] font-bold text-ink">Polices, tailles et autres valeurs{others.length > 80 ? ` (80 sur ${others.length})` : ""}</h2>
          <div className="flex flex-wrap gap-2">
            {others.slice(0, 80).map((token) => (
              <span key={token.name} className="chip">
                {token.name} · {String(token.value)}
              </span>
            ))}
          </div>
        </section>
      )}

      {figmaNames.length > 0 && (
        <section className="card flex flex-col gap-3 p-6">
          <h2 className="text-[17px] font-bold text-ink">Composants Figma</h2>
          <div className="flex flex-wrap gap-2">
            {figmaNames.map((name) => (
              <span key={name} className="chip">
                {name}
              </span>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirm}
        title="Retirer les fichiers Figma ?"
        confirmLabel="Retirer"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await api.deleteGlobalLibrary();
          setLibrary(null);
          onChanged?.();
          setConfirm(false);
        }}
      >
        <p>Les projets garderont leur bibliothèque ; leurs écrans générés reprendront les couleurs par défaut, sauf tokens dans la bibliothèque projet.</p>
      </ConfirmDialog>
    </>
  );
}

/** The React components of the design system: imported once, there in every project. */
function ReactFiles({ shared, onShared }: { shared: SharedReact; onShared: (next: SharedReact) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  /** What is about to be removed: a file, or all of them. */
  const [removing, setRemoving] = useState<{ path?: string } | null>(null);

  const run = async (task: () => Promise<SharedReact>) => {
    setBusy(true);
    try {
      onShared(await task());
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card flex flex-col gap-4 p-6" aria-labelledby="design-system-react">
      <h2 id="design-system-react" className="text-[17px] font-bold text-ink">React</h2>
      {shared.components.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shared.components.map((component) => <span key={component.id} className="chip" title={component.file}>{component.name}</span>)}
        </div>
      )}
      {!shared.components.length && <p className="hint">Aucun composant exporté dans ces fichiers : un composant s’écrit « export function Bouton(…) ».</p>}
      <MissingImports items={shared.missing} />
        <details className="text-[13px] text-ink-muted">
          <summary className="cursor-pointer">{plural(shared.files.length, "fichier", "fichiers")}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-line rounded-[10px] border border-line bg-surface-2">
            {shared.files.map((file) => (
              <li key={file.path} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-ink" title={file.path}>{file.path}</span>
                <button type="button" className="nn-icon-btn h-7 w-7 shrink-0 hover:text-danger-text" aria-label={`Retirer ${file.path}`} title="Retirer" disabled={busy} onClick={() => setRemoving({ path: file.path })}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="mt-2 text-xs font-medium text-danger-text hover:underline" disabled={busy} onClick={() => setRemoving({})}>Tout retirer</button>
        </details>
      <ConfirmDialog
        open={removing !== null}
        title={removing?.path ? `Retirer « ${removing.path} » ?` : "Retirer tous les composants React ?"}
        confirmLabel="Retirer"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const path = removing?.path;
          setRemoving(null);
          void run(() => api.deleteSharedReact(path));
        }}
      >
        <p>Tous vos projets les perdent : les composants Figma reliés reprennent leurs calques. En réimportant les mêmes fichiers, tout revient.</p>
      </ConfirmDialog>
    </section>
  );
}
