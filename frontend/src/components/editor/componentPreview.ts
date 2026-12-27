import type { ComponentSetting } from "../../player/components";
import type { Model, PNode, Screen, Variant } from "../../player/types";

/** The instance, alone, without its place in the screen. */
export function standalone(instance: PNode): PNode {
  const style = { ...instance.style };
  for (const key of ["position", "left", "top", "right", "bottom", "margin", "alignSelf", "flex", "flexGrow"]) delete style[key];
  if (style.width === "100%" || !style.width) style.width = "240px";
  return { ...instance, style, nav: undefined };
}

/** A model with this component alone on its screen. */
export function previewModel(model: Model, root: PNode, setting: ComponentSetting | null, key: string, libraryVariants?: Variant[]): Model {
  const width = Math.min(parseFloat(root.style.width ?? "320") || 320, 560) + 48;
  const height = Math.min(parseFloat(root.style.height ?? "120") || 120, 600) + 48;
  const screen: Screen = {
    id: "__component", name: "Composant", module: "", kind: "figma", width, height, links: [], behaviors: {}, groups: [],
    root: { id: "__wrap", name: "Aperçu", type: "box", style: { display: "flex", alignItems: "center", justifyContent: "center", padding: "24px", width: `${width}px`, minHeight: `${height}px`, boxSizing: "border-box", backgroundColor: "#FFFFFF" }, children: [root] },
  };
  return {
    ...model, start: screen.id, screens: [screen], modules: [],
    variants: libraryVariants ? { ...(model.variants ?? {}), [key]: libraryVariants } : model.variants,
    components: setting ? { ...(model.components ?? {}), [key]: setting } : model.components,
  };
}
