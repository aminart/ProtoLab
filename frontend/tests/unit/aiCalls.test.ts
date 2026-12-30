import { expect, test } from "vitest";
import { elapsed, tellAi, type AiActivity } from "../../src/lib/aiCalls";

const at = (change: Partial<AiActivity>): AiActivity => ({ phase: "wait", model: "gemma4:26b", attempt: 1, received: 0, seconds: 0, silent: 0, alive: null, ...change });

test("un modèle lent se distingue d’un service en panne", () => {
  expect(tellAi(null).text).toContain("Préparation");
  expect(tellAi(at({})).text).toBe("Demande envoyée à gemma4:26b");
  const slow = tellAi(at({ silent: 30, alive: true }));
  expect(slow.hint).toContain("La connexion fonctionne");
  expect(slow.trouble).toBeUndefined();
  // Not asked yet: nothing is said about the connection.
  expect(tellAi(at({ silent: 30 })).hint).toBeUndefined();
  for (const phase of ["wait", "think", "write"] as const) expect(tellAi(at({ phase, silent: 30, alive: false })).trouble).toBe(true);
});

test("l’avancement et les essais sont dits", () => {
  expect(tellAi(at({ phase: "think", received: 1240 })).text).toMatch(/^gemma4:26b réfléchit · 1\s240 caractères$/);
  expect(tellAi(at({ phase: "write", received: 10, attempt: 2 })).text).toBe("gemma4:26b écrit sa réponse, essai 2 · 10 caractères");
  expect([elapsed(9), elapsed(65), elapsed(600)]).toEqual(["9 s", "1 min 05", "10 min 00"]);
});
