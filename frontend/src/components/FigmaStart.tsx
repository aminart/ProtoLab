import { useEffect, useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { ignoredMessage, importFirst } from "../lib/importFolder";
import { useToast } from "./Toasts";
import { droppedFiles } from "./ui";

const ACCEPT = ".json,.zip,.mapline,.csv,.png,.jpg,.jpeg,.webp,.gif,.svg,.woff2,.woff,.ttf,.otf";

/** Le point de départ : on dépose le dossier de sa maquette Figma, ProtoLab trie et ouvre le prototype. */
export function FigmaStart({ projectId = null, onImported }: { /** The empty project to fill; none: a new one. */ projectId?: string | null; onImported: (projectId: string) => Promise<void> | void }) {
  const toast = useToast();
  const folder = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    folder.current?.setAttribute("webkitdirectory", "");
  }, []);

  /** An invented shop, as the plugin exports it: to see what ProtoLab does before one has a mockup at hand. */
  const example = async () => {
    const { example: sample } = await import("../lib/example");
    await take([new File([JSON.stringify(sample)], "Exemple boutique de plantes.json", { type: "application/json" })]);
  };

  const take = async (given: File[]) => {
    if (!given.length || busy) return;
    setBusy(true);
    try {
      const { project, ignored } = await importFirst(projectId, given);
      const left = ignoredMessage(ignored);
      if (left) toast("info", left);
      if (project) await onImported(project.id);
    } catch (error) {
      toast("error", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const given = Array.from(event.target.files ?? []);
    event.target.value = "";
    void take(given);
  };

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void droppedFiles(event.dataTransfer).then(take);
      }}
      className={`flex flex-col items-center gap-4 rounded-xl border-2 border-dashed px-6 py-12 text-center transition ${over ? "border-accent bg-accent-soft" : "border-line-dashed bg-surface"}`}
      aria-busy={busy}
    >
      {busy ? <Loader2 className="h-9 w-9 animate-spin text-accent" aria-hidden /> : <FolderOpen className="h-9 w-9 text-accent" aria-hidden />}
      <p className="text-[17px] font-bold text-ink" role="status">{busy ? "Import de la maquette…" : "Déposez le dossier ou le fichier de votre maquette Figma"}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => folder.current?.click()}>Choisir le dossier</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => files.current?.click()}>Choisir des fichiers</button>
      </div>
      {!projectId && <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void example()}>Essayer avec un exemple</button>}
      <details className="w-full max-w-[460px] text-[13px] leading-normal text-ink-muted">
        <summary className="cursor-pointer font-medium text-accent hover:underline">Comment obtenir ce fichier ?</summary>
        <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-left">
          <li>Dans Figma, ouvrez votre maquette, puis le menu Plugins et cherchez « Proto Export ».</li>
          <li>Sélectionnez vos écrans, ou rien pour prendre toute la page, puis cliquez « Exporter ».</li>
          <li>Déposez ici le fichier téléchargé.</li>
        </ol>
        <p className="mt-2 text-left">Vous ne le trouvez pas ? <a className="font-medium text-accent hover:underline" href="https://github.com/aminart/protolab/tree/main/figma-plugin#install" target="_blank" rel="noreferrer">L’installer depuis son dossier</a>, avec l’application Figma de bureau.</p>
      </details>
      <input ref={folder} type="file" multiple className="hidden" aria-label="Dossier de la maquette" onChange={pick} />
      <input ref={files} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Fichiers de la maquette" onChange={pick} />
    </div>
  );
}
