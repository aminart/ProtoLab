/** Le fichier importé auquel mène un import. Mêmes règles que backend/react_imports.py ; les deux sont vérifiées sur tests/fixtures/imports.json. */
const EXTENSIONS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", "/index.tsx", "/index.ts", "/index.jsx", "/index.js"];

/** Where the files of the design system sit among those of a project (backend/react_components.py). */
export const SHARED = "@design-system/";
export const samePlace = (one: string, other: string) => one.startsWith(SHARED) === other.startsWith(SHARED);

/** Relative, or an alias (« @/ui/button »). The design system and the project have their own files:
 * neither leads to those of the other. */
export function resolveImport(from: string, wanted: string, all: Record<string, unknown>): string | null {
  const root = from.startsWith(SHARED) ? SHARED : "";
  const files = Object.keys(all).filter((path) => samePlace(path, from)).map((path) => path.slice(root.length));
  const own = from.slice(root.length);
  const known = (path: string) => EXTENSIONS.map((extension) => path + extension).find((candidate) => files.includes(candidate));
  const relative = wanted.startsWith(".");
  const alias = /^(?:@|~|src)\/(.+)$/.exec(wanted)?.[1];
  if (!relative && !alias) return null;
  const parts = relative ? own.split("/").slice(0, -1) : [];
  for (const part of (relative ? wanted : alias!).split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part) parts.push(part);
  }
  let found = known(parts.join("/")) ?? (relative ? undefined : known(`src/${parts.join("/")}`));
  // Files chosen one by one, or a folder at a time, lost the folders they were in: the end of the path
  // is enough when a single file has it. Its name alone, only for files without a folder.
  let tail = wanted.replace(/^(?:@|~|src)\//, "").split("/").filter((part) => part && part !== "." && part !== "..");
  for (; tail.length && !found; tail = tail.slice(1)) {
    const ends = EXTENSIONS.map((extension) => tail.join("/") + extension);
    const matches = files.filter((path) => path !== own && ends.some((end) => path === end || path.endsWith(`/${end}`)) && (tail.length > 1 || !path.includes("/") || !own.includes("/")));
    if (matches.length === 1 || (matches.length && alias)) found = matches.reduce((best, path) => (path.length < best.length ? path : best));
  }
  return found ? root + found : null;
}
