/** Lecture et compilation, dans le navigateur, des fichiers de composants React choisis par l'utilisateur. */
import { fileLabel } from "./api";
import { plural } from "./files";

export interface CompiledFile {
  path: string;
  source: string;
  code: string;
}

export interface CompileResult {
  files: CompiledFile[];
  errors: { file: string; message: string }[];
}

const CODE = /\.(tsx|jsx|ts|js|mjs)$/i;
const SKIPPED = /(^|\/)(node_modules|dist|\.[^/]+)\/|\.d\.ts$|\.(test|spec|stories)\.[a-z]+$|(^|\/)[^/]*\.config\.[a-z]+$/i;

/** One file: TypeScript and JSX to plain JavaScript (CommonJS), a style sheet as it is. */
export async function compile(path: string, source: string): Promise<CompiledFile> {
  if (/\.css$/i.test(path)) return { path, source, code: source };
  const { transform } = await import("sucrase");
  const typed = /\.tsx?$/i.test(path);
  const { code } = transform(source, {
    transforms: [...(typed ? (["typescript"] as const) : []), ...(/\.ts$/i.test(path) ? [] : (["jsx"] as const)), "imports"],
    jsxRuntime: "automatic", production: true, filePath: path,
  });
  return { path, source, code: code.replace(/\bimport\.meta\b/g, "({env:{}})") };
}

/** The message of the compiler, without its own prefix. */
const readable = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/^Error transforming [^:]+: /, "").replace(/\((\d+):(\d+)\)$/, "(ligne $1, colonne $2)");

/** The files of a folder or of a selection; tests, settings and node_modules are left out. */
export async function compileFiles(chosen: File[]): Promise<CompileResult> {
  const kept = chosen.map((file) => ({ file, path: fileLabel(file).replace(/\\/g, "/").replace(/^\.?\/+/, "") }))
    .filter(({ path }) => !SKIPPED.test(path) && (CODE.test(path) || /\.css$/i.test(path)));
  const result: CompileResult = { files: [], errors: [] };
  if (!kept.length) throw new Error("Aucun composant trouvé : choisissez des fichiers .tsx, .jsx, .ts, .js ou .css.");
  for (const { file, path } of kept) {
    try {
      result.files.push(await compile(path, await file.text()));
    } catch (error) {
      result.errors.push({ file: path, message: readable(error) });
    }
  }
  return result;
}

/** What an import gives to save, and what to say of the files that could not be read. Throws when none can. */
export async function readyFiles(chosen: File[]): Promise<{ files: CompiledFile[]; unread: string }> {
  const { files, errors } = await compileFiles(chosen);
  if (!files.length) throw new Error(`Aucun fichier importé. ${errors.map((item) => `${item.file} : ${item.message}`).join(" ; ")}`);
  return { files, unread: errors.length ? `${plural(errors.length, "fichier non lu", "fichiers non lus")} : ${errors.slice(0, 3).map((item) => `${item.file} (${item.message})`).join(" ; ")}` : "" };
}

export const importedReact = (files: number, components: number) => `${plural(files, "fichier importé", "fichiers importés")}, ${plural(components, "composant trouvé", "composants trouvés")}.`;

export async function compileSource(path: string, source: string): Promise<CompiledFile> {
  try {
    return await compile(path, source);
  } catch (error) {
    throw new Error(`Le code ne se lit pas : ${readable(error)}`);
  }
}

export const TEMPLATE = `import { useState } from "react";

type Props = {
  label: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
};

export function MonBouton({ label = "Valider", variant = "primary", disabled = false }: Props) {
  const [hover, setHover] = useState(false);
  const plein = variant === "primary";
  return (
    <button
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        minHeight: 48,
        padding: "0 20px",
        borderRadius: 10,
        border: "1.5px solid #2F54EB",
        background: plein ? (hover ? "#1D39C4" : "#2F54EB") : hover ? "#F0F5FF" : "#FFFFFF",
        color: plein ? "#FFFFFF" : "#2F54EB",
        font: "500 16px Roboto, system-ui, sans-serif",
        opacity: disabled ? 0.45 : 1,
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
}
`;
