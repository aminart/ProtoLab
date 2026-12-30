/** Un calque de la maquette, tel qu’il se montre et réagit en ce moment. */
import type { CSSProperties, ReactNode } from "react";
import { swipe } from "../gestures";
import type { Bar } from "../motion";
import { eyeOf, isSecret, originalIndex } from "../nodes";
import { dressed, orders } from "../query";
import type { PNode } from "../types";
import { variableValue } from "../variables";
import type { WithActions } from "./actions";
import { layerChildren } from "./children";
import { editMarks } from "./editMarks";
import { type Handlers, mergeHandlers, type RenderContext } from "./env";
import { stateLook } from "./look";
import { reactLayer } from "./reactLayer";
import { textLayer } from "./textLayer";

const IMAGE_PLACEHOLDER = "linear-gradient(#D0D5DD, #D0D5DD)";

/** `bars` receives the layers that stay in place while the screen scrolls. */
export function nodeLayer(s: WithActions, bars: Bar[]) {
  const { model, state, entities, editing, asDrawn, busy, setHovered, setPressed, revealed, setRevealed, dropAt, dragged, touchDragged,
    lastClick, screen, over, nodesById, filterNodes, behaviors, values, errors, theme, chosenRecord, swapped, varsFor, digests, digestShown, chipOf,
    sorterOf, entityOf, chipNow, ask, hiddenByVariable, isClickable, visible, listRecords, figmaHandlers, carouselHandlers, itemDragHandlers,
    listDropHandlers, setValue, onClickNode, runGesture } = s;
  const { editOutline, editHandlers, editRootHandlers } = editMarks(s);
  const renderText = textLayer(s);

  const renderNode = (original: PNode, ctx: RenderContext): ReactNode => {
    if (original.layout_hidden) {
      // Hidden in ProtoLab: left out in test; in the editor, faded so that it can be shown again.
      if (!editing || asDrawn) return null;
      original = { ...original, layout_hidden: false, style: { ...original.style, opacity: "0.3", outline: "1.5px dashed #98A2B3" } };
    }
    // A layer fixed while the screen scrolls: a hidden copy keeps its place, the layer is drawn above.
    // So is the menu at the bottom of a phone screen, in test: it does not move from a screen to the next.
    const pinned = original.fixed && (screen.root?.scroll || (!editing && !over)) ? original.fixed : !editing && !over ? original.dock : undefined;
    if (pinned && !ctx.inFixed && !ctx.record) {
      const key = ctx.key + original.id;
      const placed: PNode = { ...original, style: { ...original.style, position: "relative", width: "100%", height: "100%", margin: "0" } };
      delete placed.style.left;
      delete placed.style.top;
      delete placed.style.right;
      delete placed.style.bottom;
      const top = parseFloat(pinned.top);
      const below = screen.height - top - parseFloat(pinned.height);
      const bottom = below < top;
      bars.push({
        key, name: original.name.trim().toLowerCase(), bottom, height: pinned.height,
        style: { position: "absolute", left: pinned.left, width: pinned.width, height: pinned.height, ...(bottom ? { bottom: below } : { top }) },
        node: renderNode(placed, { ...ctx, inFixed: true }),
      });
      // Out of the flow, it takes no place: nothing to keep.
      if (original.style.position === "absolute") return null;
      return <div key={key + ":spacer"} aria-hidden style={{ ...(original.style as CSSProperties), visibility: "hidden" }} />;
    }
    const other = swapped(original, ctx);
    if (other) return renderNode(other, { ...ctx, record: ctx.record ? { ...ctx.record, swaps: undefined } : undefined });
    if (original.type === "text") return renderText(original, ctx);
    if (hiddenByVariable(original, ctx)) {
      // Not shown at the start of the prototype: faded in the editor, where it can still be linked.
      if (!editing || asDrawn) return null;
      original = { ...original, style: { ...original.style, opacity: "0.35" } };
    }
    if (original.vars?.fill) {
      const fill = variableValue(original.vars.fill, varsFor(ctx));
      if (typeof fill === "string") original = { ...original, style: { ...original.style, backgroundColor: fill, background: fill } };
    }
    const shown = visible(behaviors.visibility?.[original.id], ctx);
    if (!shown && !editing) return null;
    const chip = chipOf.get(original.id);
    if (chip?.chips.active) {
      const on = chipNow(chip.list).node === original.id;
      const drawnOn = chip.chips.active === original.id;
      const model = on === drawnOn ? undefined : nodesById.get(on ? chip.chips.active : chip.chips.options.find((option) => option.node !== chip.chips.active)!.node)?.node;
      if (model) original = dressed(original, model);
    }
    const { node, action, setVariants, setting, chosen, disabled, variantUsed, usedMessage } = stateLook(s, original, ctx);
    let style: CSSProperties = { ...(node.style as CSSProperties) };
    const key = ctx.key + node.id;
    if (!shown) style.opacity = 0.35;
    // The spinner shows even with a « Chargement » variant: the label kept from the instance can make it look the same.
    const loadingHere = busy === node.id;
    if (chip && !chip.chips.active && chipNow(chip.list).node === node.id) style.boxShadow = `inset 0 0 0 2px ${theme.primary}`;
    if (filterNodes.has(node.id) && values[node.id] && !variantUsed) style.boxShadow = `inset 0 0 0 2px ${theme.primary}`;

    if (node.type === "svg") {
      if (!editing && ctx.input && isSecret(ctx.input) && eyeOf(ctx.input).has(node.id)) {
        // The eye drawn in the mockup shows the password in clear.
        const inputId = ctx.input.id;
        return (
          <svg key={key} style={{ ...style, cursor: "pointer" }} viewBox={node.viewBox} preserveAspectRatio="none" role="button"
            aria-label={revealed[inputId] ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            onClick={(event) => { event.stopPropagation(); setRevealed((current) => ({ ...current, [inputId]: !current[inputId] })); }}>
            {(node.paths ?? []).map((path, index) => (
              <path key={index} d={path.d} fill={path.fill ?? "none"} fillRule={path.rule === "evenodd" ? "evenodd" : "nonzero"} />
            ))}
          </svg>
        );
      }
      return (
        <svg key={key} style={style} viewBox={node.viewBox} preserveAspectRatio="none" aria-hidden>
          {(node.paths ?? []).map((path, index) => (
            <path key={index} d={path.d} fill={path.fill ?? "none"} fillRule={path.rule === "evenodd" ? "evenodd" : "nonzero"} />
          ))}
        </svg>
      );
    }

    let childCtx: RenderContext = ctx.record?.isRoot ? { ...ctx, record: { ...ctx.record, isRoot: false } } : ctx;
    const selectable = node.component || node.react || original.react || node.role || node.nav || action || behaviors.lists?.[node.id] || behaviors.visibility?.[node.id] ? node : undefined;
    const selectTarget = selectable ?? ctx.selectTarget ?? node;
    if (selectable) childCtx = { ...childCtx, selectTarget: selectable };
    const digest = digestShown.get(node.id);
    if (digest) childCtx = { ...childCtx, digest: { entity: digests[node.id].entity, id: digest.id } };
    let className: string | undefined = node.image ? "pl-img" : undefined;
    let extra: ReactNode[] = [];
    const sorted = sorterOf.get(node.id);
    if (sorted) {
      // The list of a real app, laid over the drawing.
      const sort = state.asked[`${screen.id}:${sorted}`]?.sort;
      if (!style.position) style.position = "relative";
      extra.push(
        <select key={key + ":sort"} aria-label="Trier" value={sort ? `${sort.field}|${sort.order}` : ""} onClick={(event) => event.stopPropagation()}
          onChange={(event) => { const [field, order] = event.target.value.split("|"); ask(sorted, { sort: field ? { field, order: order as "asc" | "desc" } : null }); }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", fontSize: 16 }}>
          <option value="">Comme au départ</option>
          {orders(entities.get(entityOf(sorted)), state.data[entityOf(sorted)] ?? []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>,
      );
    }
    if (node.role === "upload" && values[node.id]) {
      extra.push(
        <div key={key + ":file"} style={{ display: "flex", alignItems: "center", gap: 6, alignSelf: "stretch", marginTop: 6, font: `500 13px ${theme.font}`, color: theme.text }}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke={theme.primary} strokeWidth="2" strokeLinecap="round"><path d="M21 12.5l-8.6 8.6a5 5 0 01-7.1-7.1l9.2-9.2a3.3 3.3 0 014.7 4.7l-9.2 9.2a1.7 1.7 0 01-2.4-2.4l8.5-8.5" /></svg>
          {String(values[node.id])}
        </div>,
      );
    }
    if (node.role === "slider" && !editing) {
      // A real slider, in the colour of the prototype; its value is kept like a typed one.
      const value = values[node.id] !== undefined ? Number(values[node.id]) : 50;
      return (
        <div key={key} style={{ ...style, display: "flex", alignItems: "center" }} data-pl-id={original.id}>
          <input type="range" min={0} max={100} value={value} aria-label={node.name} onChange={(event) => setValue(node.id, event.target.value)}
            style={{ width: "100%", accentColor: theme.primary, cursor: "pointer" }} />
        </div>
      );
    }

    if (node.role === "input" && !ctx.inControl && !ctx.record) {
      childCtx = { ...childCtx, input: node, inputVariant: variantUsed, inControl: true };
      const error = usedMessage ? null : errors[node.id];
      // A field that is only its box: the message goes under it, not beside what is typed.
      const alone = node.input?.box === node.id;
      if (alone) {
        className = "pl-field";
        if (error) {
          if (!variantUsed) style.boxShadow = `inset 0 0 0 1.5px ${theme.danger}`;
          if (!style.position) style.position = "relative";
          delete style.overflow;
        }
      }
      if (error) {
        if (style.height && !alone) {
          style.minHeight = style.height;
          delete style.height;
        }
        extra.push(
          <div key={key + ":error"} role="alert" style={{ color: theme.danger, fontSize: 13, lineHeight: "18px", fontFamily: theme.font, alignSelf: "stretch", marginTop: 2, ...(alone ? { position: "absolute", left: 0, top: "100%", whiteSpace: "nowrap", zIndex: 1 } : {}) }}>
            {error}
          </div>,
        );
      }
    }
    if (ctx.input && ctx.input.input?.box === node.id) {
      className = "pl-field";
      if (errors[ctx.input.id] && !ctx.inputVariant) style = { ...style, boxShadow: `inset 0 0 0 1.5px ${theme.danger}` };
    }
    if (node.role === "checkbox" && values[node.id] && !variantUsed) {
      if (!style.position) style.position = "relative";
      extra.push(
        <svg key={key + ":check"} viewBox="0 0 24 24" aria-hidden style={{ position: "absolute", left: 2, top: "50%", width: 18, height: 18, transform: "translateY(-50%)" }}>
          <rect x="1" y="1" width="22" height="22" rx="5" fill={theme.primary} />
          <path d="M6 12.5l4 4 8-9" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>,
      );
    }
    const image = typeof node.image === "object" ? node.image : null;
    const picture = behaviors.pictures?.[node.id];
    const followed = picture && chosenRecord(picture.entity);
    const imageRef = (ctx.record?.photo?.includes(node.id) && (ctx.record.record._photo as string | undefined)) || (followed && picture.refs[originalIndex(followed, picture.originals)]) || image?.ref;
    const imageUrl = imageRef ? model.images?.[imageRef] : undefined;
    if (imageUrl) {
      const layer = `url("${imageUrl}")`;
      style.backgroundImage = typeof style.backgroundImage === "string" && style.backgroundImage.includes(IMAGE_PLACEHOLDER) ? style.backgroundImage.replace(IMAGE_PLACEHOLDER, layer) : layer;
      if (style.backgroundColor === "#D0D5DD") delete style.backgroundColor;
      style.backgroundSize = image!.scale === "tile" ? "auto" : image!.scale;
      style.backgroundPosition = "center";
      style.backgroundRepeat = image!.scale === "tile" ? "repeat" : "no-repeat";
    } else if (node.image) {
      if (!style.position) style.position = "relative";
      extra.push(
        <svg key={key + ":image"} viewBox="0 0 24 24" aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: 28, height: 28, transform: "translate(-50%, -50%)", opacity: 0.55 }}>
          <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="#475467" strokeWidth="1.6" />
          <circle cx="9" cy="10" r="1.8" fill="#475467" />
          <path d="M4 18l5.5-5.5 4 4 3-3L20 17" fill="none" stroke="#475467" strokeWidth="1.6" />
        </svg>,
      );
    }

    // A list bound to the data: the first item is the template, repeated for each record.
    const list = !ctx.record ? behaviors.lists?.[node.id] : undefined;
    const inside = childrenOf(node, key, ctx, childCtx, list);
    if (inside.grown && node.id === screen.root?.id) style = { ...style, minHeight: `${(parseFloat(String(style.minHeight)) || 0) + inside.grown}px` };

    const drawn = reactLayer(s, { original, key, ctx, childCtx, style, children: inside.children, chosen, disabled, setVariants });
    const children = drawn?.children ?? inside.children;
    if (drawn) {
      style = drawn.style;
      extra = drawn.extra;
      className = undefined;
    }

    if (disabled && !variantUsed && !drawn) style = { ...style, opacity: 0.45 };
    if (loadingHere && !drawn) {
      // A spinner covers the label while it loads.
      if (!style.position) style.position = "relative";
      style = { ...style, cursor: "progress" };
      extra.push(
        <span key={key + ":spin"} aria-hidden style={{ position: "absolute", inset: 0, background: "inherit", borderRadius: "inherit", zIndex: 1 }}>
          <span className="pl-spinner" />
        </span>,
      );
    }
    const stateHandlers = (setVariants || setting) && !editing
      ? {
          onMouseEnter: () => setHovered(node.id),
          onMouseLeave: () => {
            setHovered((current) => (current === node.id ? null : current));
            setPressed((current) => (current === node.id ? null : current));
          },
          ...(setting ? { onMouseDown: () => setPressed(node.id), onMouseUp: () => setPressed((current) => (current === node.id ? null : current)) } : {}),
        }
      : {};
    const itemDrag = !ctx.inFixed ? itemDragHandlers(ctx) : {};
    // A gesture set on a row goes for all the rows of its table.
    const rowIds = ctx.row && ctx.row.row.node === original.id ? Object.values(behaviors.tables ?? {}).find((item) => item.rows.some((row) => row.node === original.id))?.rows.map((row) => row.node) ?? [] : [];
    const gestures = editing ? undefined : behaviors.gestures?.[original.id] ?? rowIds.map((id) => behaviors.gestures?.[id]).find(Boolean);
    const gesture = gestures ? swipe(gestures, (does) => runGesture(does, ctx), touchDragged) : {};
    if (gestures) style = { ...style, touchAction: gestures.left || gestures.right ? "pan-y" : style.touchAction, userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" };
    const hoverHandlers = mergeHandlers(mergeHandlers(mergeHandlers(stateHandlers as Handlers, figmaHandlers(original)), carouselHandlers(original)),
      mergeHandlers(mergeHandlers(itemDrag, gesture as Handlers), list ? listDropHandlers(node, listRecords(list).length) : {}));
    const drag = ctx.record?.isRoot ? ctx.record.drag : undefined;
    // Marks read by the finger drag to find where it is (an item, or a list to drop at its end).
    const dragData: Record<string, string> = {};
    if (drag) Object.assign(dragData, { "data-pl-drag-list": drag.list, "data-pl-drag-index": String(drag.index), "data-pl-drag-vertical": drag.vertical ? "1" : "0" });
    if (list?.sortable && !editing) Object.assign(dragData, { "data-pl-drop-list": node.id, "data-pl-drop-count": String(listRecords(list).length) });
    if (drag) {
      // The item being dragged fades; a line shows where it would land.
      style = { ...style, cursor: "grab", userSelect: "none" };
      if (dragged.current?.id === ctx.record?.record.id && dragged.current?.list === drag.list) style.opacity = 0.4;
      if (dropAt?.list === drag.list) {
        const line = theme.primary;
        if (dropAt.index === drag.index) style.boxShadow = `${drag.vertical ? `inset 0 3px 0 ${line}` : `inset 3px 0 0 ${line}`}${style.boxShadow ? `, ${style.boxShadow}` : ""}`;
        else if (dropAt.index === drag.index + 1 && drag.last) style.boxShadow = `${drag.vertical ? `inset 0 -3px 0 ${line}` : `inset -3px 0 0 ${line}`}${style.boxShadow ? `, ${style.boxShadow}` : ""}`;
      }
    }

    if (editing) {
      const isRoot = node.id === screen.root?.id;
      return (
        <div key={key} className={className} data-pl-id={original.id} style={{ ...style, ...editOutline(node.id) }} {...(isRoot ? editRootHandlers : editHandlers(selectTarget))}>
          {children}
          {extra}
        </div>
      );
    }

    const clickable = isClickable(node, ctx) && !(ctx.inControl && node.role !== "checkbox");
    if (clickable) {
      className = className ? `${className} pl-click` : "pl-click";
      return (
        <div
          key={key}
          className={className}
          style={style}
          role="button"
          tabIndex={drawn ? -1 : 0}
          aria-label={node.role === "checkbox" ? node.name : undefined}
          aria-pressed={node.role === "checkbox" ? Boolean(values[node.id]) : undefined}
          aria-disabled={disabled || undefined}
          {...hoverHandlers}
          draggable={drag ? true : undefined}
          {...dragData}
          data-pl-name={node.name}
          data-pl-id={original.id}
          aria-busy={busy === node.id || undefined}
          onClick={(event) => {
            event.stopPropagation();
            lastClick.current = event.currentTarget;
            if (!disabled && busy === null) onClickNode(node, ctx);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              if (!disabled) onClickNode(node, ctx);
            }
          }}
        >
          {children}
          {extra}
        </div>
      );
    }
    // A button without a link still answers to the finger.
    if (node.role === "button" && !ctx.inControl) className = className ? `${className} pl-press` : "pl-press";
    return (
      <div key={key} className={className} style={style} {...hoverHandlers} draggable={drag ? true : undefined} {...dragData} data-pl-name={node.name} data-pl-id={original.id}>
        {children}
        {extra}
      </div>
    );
  };
  const childrenOf = layerChildren(s, renderNode);

  return renderNode;
}
