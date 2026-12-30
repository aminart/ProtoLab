import { useEffect, useState } from "react";
import { ChevronLeft, Code2, Component, Database, Download, Ellipsis, Files, Layers, ListChecks, Loader2, MessageSquare, PanelLeft, Play, Redo2, Send, Settings2, Undo2, Users, Workflow } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { AutowireView, ProjectOverview, Structure } from "../../lib/types";
import { Menu, MenuEntry, MenuLine } from "../ui";
import { PrototypeSettings } from "./PrototypeSettings";
import { ProfilesPanel, SourcesPanel } from "./SourcesPanel";

type Panel = "sources" | "profiles" | "settings" | "wiring";

/**
 * À droite de la barre du haut : Annuler, Rétablir, « Essayer », et le menu « … » de tout ce qui sert
 * de temps en temps. C'est la seule barre de l'éditeur.
 */
export function EditorActions({ project, structure, history, onUndo, onRedo, onTry, onView, componentsTodo, onInteractions, onCompare, wide, onWide, onChanged, onRemoved, onExport, onShare, comments, exporting, missingFonts }: {
  project: ProjectOverview;
  structure: Structure;
  history: { undo: string[]; redo: string[] };
  onUndo: () => void;
  onRedo: () => void;
  onTry: () => void;
  onView: (view: "components" | "data" | "comments") => void;
  /** Components whose states are still to check. */
  componentsTodo: number;
  /** Absent when no screen is shown. */
  onInteractions?: () => void;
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
  const [panel, setPanel] = useState<Panel | null>(null);
  const icon = "h-4 w-4";
  return (
    <>
      <button type="button" className="nn-icon-btn" disabled={!history.undo.length} onClick={onUndo} title={history.undo.length ? `Annuler : ${history.undo[0]} (Ctrl+Z)` : "Rien à annuler"} aria-label={history.undo.length ? `Annuler : ${history.undo[0]}` : "Rien à annuler"}>
        <Undo2 className={icon} aria-hidden />
      </button>
      <button type="button" className="nn-icon-btn" disabled={!history.redo.length} onClick={onRedo} title={history.redo.length ? `Rétablir : ${history.redo[0]} (Ctrl+Maj+Z)` : "Rien à rétablir"} aria-label={history.redo.length ? `Rétablir : ${history.redo[0]}` : "Rien à rétablir"}>
        <Redo2 className={icon} aria-hidden />
      </button>
      <button type="button" className="btn-primary min-h-[40px]" onClick={onTry}>
        <Play className={icon} aria-hidden />
        Essayer
      </button>
      <Menu label="Autres actions" trigger={exporting ? <Loader2 className={`${icon} animate-spin`} aria-hidden /> : <Ellipsis className={icon} aria-hidden />} width={panel === "settings" ? 420 : panel ? 340 : 280} onClosed={() => setPanel(null)}>
        {(close) => panel ? (
          <div className="flex flex-col gap-3 p-2.5">
            <button type="button" className="inline-flex items-center gap-1 self-start text-[13px] font-medium text-accent hover:underline" onClick={() => setPanel(null)}>
              <ChevronLeft className={icon} aria-hidden />
              Autres actions
            </button>
            {panel === "sources" && <><p className="text-sm font-bold text-ink">Fichiers importés</p><SourcesPanel project={project} missingFonts={missingFonts} onChanged={onChanged} onRemoved={onRemoved} /></>}
            {panel === "profiles" && <ProfilesPanel project={project} structure={structure} onChanged={onChanged} onRemoved={onRemoved} />}
            {panel === "settings" && <PrototypeSettings projectId={project.id} onChanged={onChanged} />}
            {panel === "wiring" && <Autowire projectId={project.id} onChanged={onChanged} />}
          </div>
        ) : (
          <>
            {project.direct
              ? <MenuEntry icon={<Database className={icon} />} onClick={() => { close(); onView("data"); }}>Données et saisie</MenuEntry>
              : <MenuEntry icon={<Component className={icon} />} note={componentsTodo > 0 && <span className="chip chip-warning px-2 py-0" title="Des états manquent">{componentsTodo}</span>} onClick={() => { close(); onView("components"); }}>Composants</MenuEntry>}
            <MenuEntry icon={<Files className={icon} />} onClick={() => setPanel("sources")}>Fichiers importés</MenuEntry>
            <MenuEntry icon={<Users className={icon} />} onClick={() => setPanel("profiles")}>Profils de test</MenuEntry>
            <MenuEntry icon={<Settings2 className={icon} />} onClick={() => setPanel("settings")}>Réglages du prototype</MenuEntry>
            <MenuEntry icon={<Workflow className={icon} />} onClick={() => setPanel("wiring")}>Liens automatiques</MenuEntry>
            {(onInteractions || onCompare || onWide) && <MenuLine />}
            {onInteractions && <MenuEntry icon={<ListChecks className={icon} />} onClick={() => { close(); onInteractions(); }}>Interactions de l’écran</MenuEntry>}
            {onCompare && <MenuEntry icon={<Layers className={icon} />} onClick={() => { close(); onCompare(); }}>Comparer à Figma</MenuEntry>}
            {onWide && <MenuEntry icon={<PanelLeft className={icon} />} onClick={() => { close(); onWide(); }}>{wide ? "Afficher les colonnes" : "Masquer les colonnes"}</MenuEntry>}
            <MenuLine />
            <MenuEntry icon={<Send className={icon} />} disabled={exporting} onClick={() => { close(); onShare(); }}>Partager pour avis</MenuEntry>
            <MenuEntry icon={<MessageSquare className={icon} />} note={comments > 0 && <span className="chip px-2 py-0" title="À traiter">{comments}</span>} onClick={() => { close(); onView("comments"); }}>Commentaires</MenuEntry>
            <MenuLine />
            <MenuEntry icon={<Download className={icon} />} disabled={exporting} onClick={() => { close(); onExport("html"); }}>Exporter en HTML</MenuEntry>
            <MenuEntry icon={<Code2 className={icon} />} disabled={exporting} onClick={() => { close(); onExport("react"); }}>Exporter le projet React</MenuEntry>
          </>
        )}
      </Menu>
    </>
  );
}

function Autowire({ projectId, onChanged }: { projectId: string; onChanged: () => Promise<void> | void }) {
  const [wiring, setWiring] = useState<AutowireView | null>(null);

  useEffect(() => {
    api.autowire(projectId).then(setWiring).catch(() => setWiring(null));
  }, [projectId]);

  const rule = async (key: "children" | "back" | "next", value: boolean) => {
    setWiring(await api.setAutowire(projectId, { [key]: value }));
    await onChanged();
  };
  const rules: { key: "children" | "back" | "next"; label: string; hint: string }[] = [
    { key: "children", label: "Un bouton au nom d’une carte enfant y est relié", hint: "« Nouvelle demande » → la carte Nouvelle demande" },
    { key: "back", label: "Retour, Annuler, Fermer reviennent en arrière", hint: "à la carte parente, ou ferment la fenêtre" },
    { key: "next", label: "Valider, Envoyer, Enregistrer avancent", hint: "à la première carte enfant, sinon à la carte suivante" },
  ];
  return (
    <div>
      <p className="text-sm font-bold text-ink">Reliés par le plan {wiring && <span className="font-normal text-ink-muted">· {plural(wiring.total, "lien", "liens")}</span>}</p>
      <p className="hint mt-0.5">Les boutons sans lien Figma sont reliés d’après le plan. Un lien choisi à la main reste prioritaire.</p>
      <div className="mt-3 flex flex-col gap-3">
        {rules.map((item) => (
          <label key={item.key} className="flex cursor-pointer items-start gap-2.5 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={wiring?.rules[item.key] ?? true} disabled={!wiring} onChange={(event) => void rule(item.key, event.target.checked)} />
            <span>
              <span className="text-ink">{item.label}</span>
              {wiring && <span className="ml-1 text-ink-subtle">({wiring.counts[item.key] ?? 0})</span>}
              <span className="block text-[12px] text-ink-subtle">{item.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
