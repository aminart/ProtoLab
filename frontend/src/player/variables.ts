/** Les variables Figma et leurs expressions, telles qu’elles valent pendant l’essai. */
import type { Expr, Model } from "./types";

export type VarState = { model: Model; fvars: Record<string, unknown>; modes: Record<string, string> };

/** The current value of a Figma variable: changed during the test, else its value in the current mode. */
export function variableValue(id: string, state: VarState, depth = 0): unknown {
  if (depth > 20) return null;
  if (Object.prototype.hasOwnProperty.call(state.fvars, id)) return state.fvars[id];
  const variable = state.model.figma_variables?.[id];
  if (!variable) return null;
  const collection = state.model.figma_collections?.[variable.collection];
  const mode = state.modes[variable.collection] ?? collection?.default ?? Object.keys(variable.values)[0];
  const value = variable.values[mode] ?? Object.values(variable.values)[0];
  if (value && typeof value === "object" && "var" in (value as Record<string, unknown>)) return variableValue(String((value as { var: string }).var), state, depth + 1);
  return value ?? null;
}

const toNumber = (value: unknown): number => (typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : parseFloat(String(value ?? "")) || 0);

/** A Figma expression (« si panier > 0 », « compteur + 1 »). */
export function evaluate(expr: Expr | null | undefined, state: VarState): unknown {
  if (!expr) return null;
  if ("lit" in expr) return expr.lit;
  if ("var" in expr) return variableValue(expr.var, state);
  const args = expr.args.map((arg) => evaluate(arg, state));
  const [a, b] = args;
  switch (expr.fn) {
    case "ADDITION": return typeof a === "string" || typeof b === "string" ? `${a ?? ""}${b ?? ""}` : toNumber(a) + toNumber(b);
    case "SUBTRACTION": return toNumber(a) - toNumber(b);
    case "MULTIPLICATION": return toNumber(a) * toNumber(b);
    case "DIVISION": return toNumber(b) === 0 ? 0 : toNumber(a) / toNumber(b);
    case "EQUALS": return a === b || String(a) === String(b);
    case "NOT_EQUAL": return !(a === b || String(a) === String(b));
    case "LESS_THAN": return toNumber(a) < toNumber(b);
    case "LESS_THAN_OR_EQUAL": return toNumber(a) <= toNumber(b);
    case "GREATER_THAN": return toNumber(a) > toNumber(b);
    case "GREATER_THAN_OR_EQUAL": return toNumber(a) >= toNumber(b);
    case "AND": return args.every(Boolean);
    case "OR": return args.some(Boolean);
    case "NOT": return !a;
    case "NEGATE": return -toNumber(a);
    default: return null;
  }
}
