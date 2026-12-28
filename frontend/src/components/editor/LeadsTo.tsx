import type { Model, PNode, Screen } from "../../player/types";

/** Les écrans où un élément peut être relié : ceux prévus depuis cet écran (arborescence, flow) d'abord. */
export function ScreenChoices({ model, screen, pages }: { model: Model; screen: Screen; pages?: Screen[] }) {
  const items = pages ?? model.screens.filter((item) => item.id !== screen.id);
  const names = new Map(items.map((item) => [item.id, item.name]));
  const targets = (global: boolean) => [...new Set(screen.links.filter((link) => (link.source === "global") === global).map((link) => link.target))].filter((id) => names.has(id));
  const planned = targets(false);
  const globals = targets(true).filter((id) => !planned.includes(id));
  const others = items.filter((item) => !planned.includes(item.id) && !globals.includes(item.id));
  const group = (label: string, ids: string[]) => ids.length > 0 && (
    <optgroup label={label}>
      {ids.map((id) => <option key={id} value={id}>{names.get(id)}</option>)}
    </optgroup>
  );
  return (
    <>
      {group("Prévus depuis cet écran", planned)}
      {group("Écrans globaux", globals)}
      {group(planned.length || globals.length ? "Autres écrans" : "Écrans", others.map((item) => item.id))}
    </>
  );
}

/** D'où vient un lien que l'on n'a pas choisi soi-même. */
export function linkOrigin(node: PNode): string {
  const origin = node.nav?.source === "auto"
    ? node.nav.rule === "back" ? "Relié par l’arbre : « Retour » revient à la carte parente." : "Relié par l’arbre : « Valider » passe à la carte suivante."
    : node.nav?.from_flow ? "Lien prévu par la structure, repris d’office." : "Lien venu de Figma.";
  return `${origin} Choisir un autre écran le remplace.`;
}
