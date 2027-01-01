/** « Prêt pour un test ? » : ce qui risque de bloquer ou de surprendre un participant. */
import type { Model, PNode, Screen } from "../../player/types";
import { nodeLabel, walk, wiredTargets } from "./describe";

export interface Issue {
  level: "warning" | "info";
  title: string;
  detail: string;
  screen?: string;
  node?: string;
}

/** Elements that look clickable (buttons) and do nothing. */
function idleButtons(screen: Screen): PNode[] {
  const listTargets = new Set<string>();
  const filters = new Set<string>();
  for (const list of Object.values(screen.behaviors.lists ?? {})) {
    if (list.target) walk(screen.root, (node) => node.id === list.template && walk(node, (child) => listTargets.add(child.id)));
    for (const filter of list.filters ?? []) filters.add(filter.node);
  }
  const idle: PNode[] = [];
  walk(screen.root, (node) => {
    if (node.role !== "button") return;
    if (node.nav || node.change?.click || screen.behaviors.actions?.[node.id] || listTargets.has(node.id) || filters.has(node.id)) return;
    // A menu bar whose entries each lead somewhere.
    let leads = false;
    walk(node, (child) => { leads ||= Boolean(child.nav || screen.behaviors.actions?.[child.id]); });
    if (!leads) idle.push(node);
  });
  return idle;
}

export function readiness(model: Model, missingImages: number): Issue[] {
  const issues: Issue[] = [];
  const screens = new Map(model.screens.map((screen) => [screen.id, screen]));
  const wired = new Map(model.screens.map((screen) => [screen.id, screen.root ? wiredTargets(screen) : new Set(screen.links.map((link) => link.target))]));

  // Reachable from the start (and from each profile's start).
  const starts = [model.start, ...(model.profiles ?? []).map((profile) => profile.start)].filter((id): id is string => Boolean(id && screens.has(id)));
  const reached = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length) {
    const id = queue.shift()!;
    for (const target of wired.get(id) ?? []) {
      if (!reached.has(target) && screens.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  const unreachable = model.screens.filter((screen) => !reached.has(screen.id));
  if (unreachable.length) {
    issues.push({
      level: "warning",
      title: `${unreachable.length} écran${unreachable.length > 1 ? "s" : ""} qu’aucun parcours n’atteint`,
      detail: unreachable.map((screen) => screen.name).join(", ") + ". Reliez-les depuis un autre écran, ou masquez-les.",
      screen: unreachable[0].id,
    });
  }

  for (const screen of model.screens) {
    const idle = screen.root ? idleButtons(screen) : [];
    if (idle.length) {
      issues.push({
        level: "warning",
        title: `« ${screen.name} » : ${idle.length} bouton${idle.length > 1 ? "s" : ""} sans effet`,
        detail: idle.slice(0, 4).map((node) => `« ${nodeLabel(node)} »`).join(", ") + (idle.length > 4 ? "…" : "") + ". Un participant cliquera dessus.",
        screen: screen.id,
        node: idle[0].id,
      });
    }
    let backLink = false;
    walk(screen.root, (node) => {
      if (node.nav?.kind === "back" || screen.behaviors.actions?.[node.id]?.type === "back") backLink = true;
    });
    if (screen.root && !screen.overlay && !(wired.get(screen.id)?.size) && !backLink && reached.has(screen.id)) {
      issues.push({ level: "info", title: `« ${screen.name} » : pas de sortie`, detail: "Le participant ne peut pas en repartir. C’est normal pour un écran de fin.", screen: screen.id });
    }
    let inputs = 0;
    walk(screen.root, (node) => {
      if (node.role === "input") inputs++;
    });
    if (inputs && !Object.keys(screen.behaviors.fields ?? {}).length) {
      issues.push({ level: "info", title: `« ${screen.name} » : formulaire sans règles`, detail: "Les champs acceptent n’importe quelle saisie, même vide.", screen: screen.id });
    }
    const unbound = (screen.groups ?? []).filter((group) => !screen.behaviors.lists?.[group.container]);
    if (unbound.length && model.entities.length) {
      issues.push({ level: "info", title: `« ${screen.name} » : liste figée`, detail: "Elle affiche les éléments de la maquette, pas les données : une création n’y apparaîtra pas.", screen: screen.id, node: unbound[0].container });
    }
  }

  const deduced = model.screens.filter((screen) => !screen.root);
  if (deduced.length) {
    issues.push({ level: "info", title: `${deduced.length} écran${deduced.length > 1 ? "s" : ""} sans maquette`, detail: `${deduced.map((screen) => screen.name).join(", ")} : affichés en version simple.`, screen: deduced[0].id });
  }
  if (missingImages) {
    issues.push({ level: "info", title: `${missingImages} image${missingImages > 1 ? "s" : ""} manquante${missingImages > 1 ? "s" : ""}`, detail: `${missingImages > 1 ? "Un gris les remplace" : "Un gris la remplace"} : liste des écrans, « + › Images et rendus Figma ».` });
  }
  return issues;
}
