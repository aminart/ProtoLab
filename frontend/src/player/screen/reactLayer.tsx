/** Un calque dessiné par un composant React importé, à la place de ceux de la maquette. */
import { type CSSProperties, lazy, type ReactNode, Suspense } from "react";
import type { FrameClick } from "../ReactFrame";
import { drawnLabel, isSecret, walkNodes } from "../nodes";
import type { PNode } from "../types";
import { type InteractionState, norm, targetProps } from "../variants";
import type { WithActions } from "./actions";
import type { RenderContext } from "./env";
import { stateLook } from "./look";

// Loaded only by the prototypes that use React components (it brings React for the frames).
const ReactFrame = lazy(() => import("../ReactFrame"));

/** What places an element among the others, as opposed to what draws it. */
const PLACE = ["position", "left", "top", "right", "bottom", "margin", "marginLeft", "marginRight", "marginTop", "marginBottom", "width", "minWidth", "maxWidth", "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "order", "zIndex", "opacity"] as const;

/** Null when the layer is not linked to a component. */
export function reactLayer(s: WithActions, { original, key, ctx, childCtx, style, children, chosen, disabled, setVariants }: {
  original: PNode;
  key: string;
  ctx: RenderContext;
  childCtx: RenderContext;
  style: CSSProperties;
  children: ReactNode[];
} & Pick<ReturnType<typeof stateLook>, "chosen" | "disabled" | "setVariants">) {
  const { model, state, editing, busy, recordClick, filterNodes, fieldValue, values, errors, theme, isClickable, reactProps, setValue,
    checkOnBlur, onClickNode } = s;
  const bundle = model.react;
  const drawn = original.react && bundle?.components[original.react.component] ? original.react : null;
  if (!drawn || !bundle) return null;
  // Drawn by a React component: the layers of the mockup are shown until it is there, or if it fails.
  const place: CSSProperties = {};
  const inner: CSSProperties = { ...style, width: "100%" };
  for (const property of PLACE) {
    if (style[property] === undefined) continue;
    (place as Record<string, unknown>)[property] = style[property];
    if (property !== "width") delete inner[property];
  }
  if (inner.position === undefined) inner.position = "relative";
  const tall = !drawn.link && style.height !== undefined;
  if (tall) place.height = style.height;
  const error = original.role === "input" && !ctx.record ? errors[original.id] : undefined;
  const fallback = <div style={inner}>{children}</div>;
  const checked = original.role === "checkbox" || filterNodes.has(original.id) ? Boolean(values[original.id]) : null;
  const instance = chosen ?? original.component?.props ?? {};
  const interaction: InteractionState | null = disabled ? "disabled" : error ? "error" : null;
  const shownProps = (setVariants && targetProps(setVariants, instance, interaction, checked)) || instance;
  const props = { ...reactProps(original, shownProps, ctx) };
  const flags = bundle.components[drawn.component].flags;
  const flag = (names: string[], on: boolean) => { const name = names.find((item) => flags.includes(item)); if (name && on) props[name] = true; };
  flag(["disabled", "isDisabled"], disabled);
  flag(["loading", "isLoading"], busy === original.id);
  flag(["error", "invalid", "hasError", "isInvalid"], Boolean(error));
  if (checked !== null) flag(["checked", "isChecked", "selected", "isSelected", "active"], checked);
  const inside: PNode[] = [];
  for (const child of original.children ?? []) walkNodes(child, (item) => { if (isClickable(item, childCtx)) inside.push(item); });
  const stretched = style.width !== undefined || style.flex !== undefined || style.flexGrow !== undefined || style.alignSelf === "stretch" || (style.left !== undefined && style.right !== undefined);
  const frame = (
    <Suspense key={key + ":react"} fallback={fallback}>
      <ReactFrame
        bundle={bundle} component={drawn.component} props={props} font={theme.font} still={editing} hug={!stretched} tall={tall} fallback={fallback}
        value={original.role === "input" && !ctx.record ? fieldValue(original.id, values, state.typed) || undefined : undefined}
        secret={original.role === "input" && isSecret(original)}
        onInput={original.role === "input" && !ctx.record ? (value) => setValue(original.id, value) : undefined}
        onBlur={original.role === "input" && !ctx.record ? () => checkOnBlur(original.id) : undefined}
        onClick={(click: FrameClick, element) => {
          const wanted = norm(click.label);
          const target = wanted ? inside.find((item) => norm(drawnLabel(item)) === wanted) : undefined;
          if (target && busy === null) {
            // A button inside the component keeps the interaction of its layer.
            recordClick(element, { x: click.x, y: click.y }, target);
            onClickNode(target, childCtx);
            return;
          }
          if (click.field && !isClickable(original, ctx)) return recordClick(element, { x: click.x, y: click.y }, original);
          // As a click on the element itself: its interaction, or that of what is around it.
          element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: click.x, clientY: click.y }));
        }}
      />
    </Suspense>
  );
  return {
    style: place,
    children: [frame] as ReactNode[],
    extra: error ? [<div key={key + ":error"} role="alert" style={{ color: theme.danger, fontSize: 13, lineHeight: "18px", fontFamily: theme.font, marginTop: 2 }}>{error}</div>] : [],
  };
}
