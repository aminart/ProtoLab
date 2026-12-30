/** L’état d’un composant (survol, erreur, coché, inactif…) : la variante de Figma qui le dessine, et ses réglages. */
import { applyLook, candidateStates } from "../components";
import type { PNode } from "../types";
import { adaptVariant, findVariant, type InteractionState, sameProps } from "../variants";
import type { WithActions } from "./actions";
import type { RenderContext } from "./env";

/** The layer as its state draws it. */
export function stateLook(s: WithActions, original: PNode, ctx: RenderContext) {
  const { model, state, editing, busy, hovered, pressed, focused, variantKey, settingOf, filterNodes, behaviors, values, errors, screenInvalid } = s;

  let node = original;
  // Component states: the instance is drawn with another variant of its set when there is one.
  const setKey = node.component?.setKey;
  const setVariants = setKey ? model.variants?.[setKey] : undefined;
  const action = behaviors.actions?.[node.id];
  const disabled = Boolean(!editing && action?.disabled_until_valid && screenInvalid);
  const fieldError = node.role === "input" && !ctx.record ? errors[node.id] ?? null : null;
  let variantUsed = false;
  let usedMessage = false;
  // A variant chosen by a click (accordion, tab, switch).
  const chosen = setVariants && !ctx.record ? state.variants[variantKey(node.id)] : undefined;
  if (setVariants && chosen && node.component && !sameProps(chosen, node.component.props)) {
    const variant = setVariants.find((item) => sameProps(item.props, chosen));
    if (variant) {
      node = adaptVariant(variant, node, null, { variantHeight: true }).node;
      variantUsed = true;
    }
  }
  const setting = settingOf(original);
  let lookState: string | null = chosen && setting?.click && sameProps(chosen, setting.states[setting.click]?.props ?? {}) ? setting.click : null;
  const hoverChange = node.change?.hover ?? (setting?.hover ? setting.states[setting.hover]?.props ?? undefined : undefined);
  if (setVariants && hoverChange && hovered === node.id && !editing) {
    const variant = setVariants.find((item) => sameProps(item.props, hoverChange));
    if (variant) {
      node = adaptVariant(variant, node, null).node;
      variantUsed = true;
      lookState = setting?.hover ?? "hover";
    }
  } else if (setVariants && node.type === "box") {
    const interaction: InteractionState | null = disabled ? "disabled" : fieldError ? "error" : focused === node.id ? "focus" : hovered === node.id && !editing && !node.change?.hover ? "hover" : null;
    const checked = node.role === "checkbox" || filterNodes.has(node.id) ? Boolean(values[node.id]) : null;
    // The states set in ProtoLab first: the variant chosen once for every instance.
    const situation = { disabled, error: Boolean(fieldError), pressed: pressed === node.id && !editing, focus: focused === node.id, checked: Boolean(checked), hover: hovered === node.id && !editing };
    const candidates = busy === node.id ? ["loading", ...candidateStates(situation)] : candidateStates(situation);
    const mapped = setting ? candidates.find((id) => setting.states[id]?.props) : undefined;
    const mappedVariant = mapped ? setVariants.find((item) => sameProps(item.props, setting!.states[mapped]!.props!)) : undefined;
    const variant = mappedVariant ?? (interaction || checked !== null ? findVariant(setVariants, node.component?.props ?? {}, interaction, checked) : null);
    if (variant) {
      const adapted = adaptVariant(variant, node, fieldError);
      node = adapted.node;
      usedMessage = adapted.usedMessage;
      variantUsed = true;
      lookState = mapped ?? interaction ?? (checked ? "checked" : null);
    }
  }
  if (setting && !editing && !lookState) {
    // A state without its own variant can still have its own look (a darker background on hover).
    const situation = { disabled, error: Boolean(fieldError), pressed: pressed === node.id, focus: focused === node.id, checked: false, hover: hovered === node.id };
    lookState = candidateStates(situation).find((id) => setting.states[id]?.style) ?? null;
  }
  if (setting) node = applyLook(node, setting, lookState, pressed === node.id && !editing && !setting.states.pressed?.props);

  return { node, action, setVariants, setting, chosen, disabled, variantUsed, usedMessage };
}
