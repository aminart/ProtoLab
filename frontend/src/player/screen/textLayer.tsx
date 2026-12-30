/** Un calque texte : un champ à remplir, un lien, ou le texte lui-même. */
import type { CSSProperties, ReactNode } from "react";
import { eyeOf, isSecret } from "../nodes";

import type { PNode } from "../types";
import { variableValue } from "../variables";
import type { WithActions } from "./actions";
import { editMarks } from "./editMarks";
import type { RenderContext } from "./env";

export function textLayer(s: WithActions) {
  const { state, editing, asDrawn, setFocused, revealed, setRevealed, filterNodes, fieldValue, behaviors, values, errors, theme,
    swapped, varsFor, hiddenByVariable, isClickable, visible, textOf, figmaHandlers, setValue, checkOnBlur, onClickNode } = s;
  const { editOutline, editHandlers } = editMarks(s);

  const renderText = (original: PNode, ctx: RenderContext): ReactNode => {
    const other = swapped(original, ctx);
    if (other) return renderText(other, { ...ctx, record: ctx.record ? { ...ctx.record, swaps: undefined } : undefined });
    if (hiddenByVariable(original, ctx)) {
      if (!editing || asDrawn) return null;
      original = { ...original, style: { ...original.style, opacity: "0.35" } };
    }
    let node = original;
    if (node.vars?.color) {
      const color = variableValue(node.vars.color, varsFor(ctx));
      if (typeof color === "string") node = { ...node, style: { ...node.style, color } };
    }
    const shown = visible(behaviors.visibility?.[node.id], ctx);
    if (!shown && !editing) return null;
    const text = textOf(node, ctx);
    if (ctx.input && ctx.input.input?.valueText === node.id) {
      const inputNode = ctx.input;
      const rule = behaviors.fields?.[inputNode.id];
      const style: CSSProperties = { ...(node.style as CSSProperties), color: theme.text, ["--pl-ph" as string]: node.style.color ?? "#98A2B3", minWidth: 0 };
      if (!node.style.width && !node.style.flex) style.width = "100%";
      const common = {
        className: "pl-input",
        style,
        value: fieldValue(inputNode.id, values, state.typed),
        placeholder: inputNode.input?.placeholder ?? "",
        "aria-label": inputNode.input?.label || inputNode.name,
        "aria-invalid": Boolean(errors[inputNode.id]),
        onChange: (event: { target: { value: string } }) => setValue(inputNode.id, event.target.value),
        onFocus: () => setFocused(inputNode.id),
        onBlur: () => {
          setFocused((current) => (current === inputNode.id ? null : current));
          checkOnBlur(inputNode.id);
        },
        readOnly: editing,
        tabIndex: editing ? -1 : undefined,
      };
      if (inputNode.input?.multiline || rule?.format === "long_text") return <textarea key={ctx.key + node.id} rows={3} {...common} />;
      if (rule?.format === "select" && rule.options?.length) {
        // A real drop-down list: its choices set in Properties, or the values of a data column of the same name.
        return (
          <select key={ctx.key + node.id} {...common} style={{ ...style, appearance: "none", cursor: "pointer", color: common.value ? theme.text : (node.style.color ?? "#98A2B3") }}>
            <option value="">{inputNode.input?.placeholder || "Choisir…"}</option>
            {rule.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        );
      }
      const secret = isSecret(inputNode);
      const type = secret && !revealed[inputNode.id] ? "password" : rule?.format === "email" ? "email" : rule?.format === "date" ? "date" : rule?.format === "phone" ? "tel" : "text";
      const field = <input key={ctx.key + node.id} type={type} inputMode={rule?.format === "number" ? "decimal" : undefined} {...common} />;
      if (!secret || editing || eyeOf(inputNode).size) return field;
      // No eye drawn in the mockup: one is added, to show the password in clear.
      return [
        field,
        <button key={ctx.key + node.id + ":eye"} type="button" aria-label={revealed[inputNode.id] ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          onClick={(event) => { event.stopPropagation(); setRevealed((current) => ({ ...current, [inputNode.id]: !current[inputNode.id] })); }}
          style={{ border: 0, background: "transparent", padding: 2, margin: "-6px 0 -6px 4px", cursor: "pointer", color: node.style.color ?? "#667085", flexShrink: 0, display: "flex",
            // Without auto layout, the field does not place it at its end.
            ...(node.style.position === "absolute" ? { position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)" } : {}) }}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
            {revealed[inputNode.id] ? null : <path d="M4 4l16 16" />}
          </svg>
        </button>,
      ];
    }
    const content: ReactNode =
      node.spans && text === node.text
        ? node.spans.map((span, index) => (span.style ? <span key={index} style={span.style as CSSProperties}>{span.text}</span> : span.text))
        : text;
    if (editing) {
      const target = ctx.selectTarget ?? node;
      return (
        <div key={ctx.key + node.id} className="pl-text" data-pl-id={node.id} style={{ ...(node.style as CSSProperties), ...editOutline(node.id), ...(shown ? {} : { opacity: 0.35 }) }} {...editHandlers(target)}>
          {content}
        </div>
      );
    }
    if (isClickable(node, ctx) && !ctx.inControl) {
      // A text link (« Mot de passe oublié ? », « Annuler »), a filter written as text.
      const active = filterNodes.has(node.id) && values[node.id];
      return (
        <div
          key={ctx.key + node.id}
          className="pl-text pl-click"
          data-pl-id={node.id}
          style={{ ...(node.style as CSSProperties), ...(active ? { textDecoration: "underline", textUnderlineOffset: 4 } : {}) }}
          role="button"
          tabIndex={0}
          aria-pressed={filterNodes.has(node.id) ? Boolean(values[node.id]) : undefined}
          onClick={(event) => {
            event.stopPropagation();
            onClickNode(node, ctx);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              onClickNode(node, ctx);
            }
          }}
        >
          {content}
        </div>
      );
    }
    return (
      <div key={ctx.key + node.id} className="pl-text" style={node.style as CSSProperties} data-pl-name={node.name} data-pl-id={node.id} {...figmaHandlers(node)}>
        {content}
      </div>
    );
  };

  return renderText;
}
