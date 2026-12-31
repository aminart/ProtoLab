/** Le même jeu de cas que tests/test_react_imports.py. */
import { expect, test } from "vitest";
import cases from "../../../tests/fixtures/imports.json";
import { resolveImport } from "../../src/player/imports";

test.each(cases)("$why", ({ files, from, wanted, to }) => {
  expect(resolveImport(from, wanted, Object.fromEntries(files.map((path) => [path, ""])))).toBe(to);
});
