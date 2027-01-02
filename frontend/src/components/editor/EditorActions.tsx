import { useState } from "react";
import { ChevronLeft, Code2, Component, Database, Download, Ellipsis, Files, Layers, Loader2, MessageSquare, PanelLeft, Play, Redo2, Send, Share2, Undo2, Zap } from "lucide-react";
import type { ProjectOverview } from "../../lib/types";
import { Menu, MenuEntry, MenuLine } from "../ui";
import { SourcesPanel } from "./SourcesPanel";

/**
 * À droite de la barre du haut : Annuler, Rétablir, « Partager », « Essayer », et le menu « … » de tout ce qui sert
 * de temps en temps. C'est la seule barre de l'éditeur.
 */
export function EditorActions({ project, history, onUndo, onRedo, onTry, onView, componentsTodo, onBehavior, onCompare, wide, onWide, onChanged, onRemoved, onExport, onShare, comments, exporting, missingFonts }: {
  project: ProjectOverview;
  history: { undo: string[]; redo: string[] };
  onUndo: () => void;
  onRedo: () => void;
  onTry: () => void;
  onView: (view: "components" | "data" | "comments") => void;
  /** Components whose states are still to check. */
  componentsTodo: number;
  /** What the screen and the prototype do, in the right panel. */
  onBehavior: () => void;
  /** Absent without an image of the screen in Figma. */
  onCompare?: () => void;
  /** The columns are folded, to leave the room to the screen. */
  wide: boolean;
  /** Absent when no screen is shown. */
  onWide?: () => void;
  onChanged: () => Promise<void> | void;
  onRemoved: (message: string) => Promise<void> | void;
  onExport: (what: "html" | "react") => void;
  /** The prototype as a file to comment on. */
  onShare: () => void;
  /** Comments received, still to handle. */
  comments: number;
  exporting: boolean;
  missingFonts: string[];
}) {
  const [files, setFiles] = useState(false);
  const icon = "h-4 w-4";
  return (
    <>
      <button type="button" className="nn-icon-btn" disabled={!history.undo.length} onClick={onUndo} title={history.undo.length ? `Annuler : ${history.undo[0]} (Ctrl+Z)` : "Rien à annuler"} aria-label={history.undo.length ? `Annuler : ${history.undo[0]}` : "Rien à annuler"}>
        <Undo2 className={icon} aria-hidden />
      </button>
      <button type="button" className="nn-icon-btn" disabled={!history.redo.length} onClick={onRedo} title={history.redo.length ? `Rétablir : ${history.redo[0]} (Ctrl+Maj+Z)` : "Rien à rétablir"} aria-label={history.redo.length ? `Rétablir : ${history.redo[0]}` : "Rien à rétablir"}>
        <Redo2 className={icon} aria-hidden />
      </button>
      <Menu className="btn-secondary min-h-[40px]" width={300} trigger={(
        <>
          {exporting ? <Loader2 className={`${icon} animate-spin`} aria-hidden /> : <Share2 className={icon} aria-hidden />}
          Partager
          {comments > 0 && <span className="chip px-2 py-0" title="Commentaires à traiter">{comments}<span className="sr-only"> commentaires à traiter</span></span>}
        </>
      )}>
        {(close) => (
          <>
            <MenuEntry icon={<Send className={icon} />} hint="Un fichier à commenter dans le navigateur" disabled={exporting} onClick={() => { close(); onShare(); }}>Demander un avis</MenuEntry>
            <MenuEntry icon={<MessageSquare className={icon} />} note={comments > 0 && <span className="chip px-2 py-0" title="À traiter">{comments}</span>} onClick={() => { close(); onView("comments"); }}>Commentaires reçus</MenuEntry>
            <MenuLine />
            <MenuEntry icon={<Download className={icon} />} disabled={exporting} onClick={() => { close(); onExport("html"); }}>Exporter en HTML</MenuEntry>
            <MenuEntry icon={<Code2 className={icon} />} disabled={exporting} onClick={() => { close(); onExport("react"); }}>Exporter le projet React</MenuEntry>
          </>
        )}
      </Menu>
      <button type="button" className="btn-primary min-h-[40px]" onClick={onTry}>
        <Play className={icon} aria-hidden />
        Essayer
      </button>
      <Menu label="Autres actions" trigger={<Ellipsis className={icon} aria-hidden />} width={files ? 340 : 280} onClosed={() => setFiles(false)}>
        {(close) => files ? (
          <div className="flex flex-col gap-3 p-2.5">
            <button type="button" className="inline-flex items-center gap-1 self-start text-[13px] font-medium text-accent hover:underline" onClick={() => setFiles(false)}>
              <ChevronLeft className={icon} aria-hidden />
              Autres actions
            </button>
            <p className="text-sm font-bold text-ink">Fichiers importés</p>
            <SourcesPanel project={project} missingFonts={missingFonts} onChanged={onChanged} onRemoved={onRemoved} />
          </div>
        ) : (
          <>
            {project.direct && <MenuEntry icon={<Database className={icon} />} onClick={() => { close(); onView("data"); }}>Données</MenuEntry>}
            <MenuEntry icon={<Zap className={icon} />} hint="Clics, automatismes, transitions, variables" onClick={() => { close(); onBehavior(); }}>Comportement</MenuEntry>
            <MenuEntry icon={<Component className={icon} />} note={!project.direct && componentsTodo > 0 && <span className="chip chip-warning px-2 py-0" title="Des états manquent">{componentsTodo}</span>} onClick={() => { close(); onView("components"); }}>Composants et design system</MenuEntry>
            <MenuEntry icon={<Files className={icon} />} onClick={() => setFiles(true)}>Fichiers importés</MenuEntry>
            {(onCompare || onWide) && <MenuLine />}
            {onCompare && <MenuEntry icon={<Layers className={icon} />} onClick={() => { close(); onCompare(); }}>Comparer à Figma</MenuEntry>}
            {onWide && <MenuEntry icon={<PanelLeft className={icon} />} onClick={() => { close(); onWide(); }}>{wide ? "Afficher les colonnes" : "Masquer les colonnes"}</MenuEntry>}
          </>
        )}
      </Menu>
    </>
  );
}
