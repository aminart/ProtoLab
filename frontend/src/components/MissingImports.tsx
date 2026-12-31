import { AlertTriangle } from "lucide-react";
import type { MissingImport } from "../lib/types";

const VISIBLE = 5;
const base = (path: string) => path.split("/").pop() ?? path;

/** Ce que demandent des composants React et qui n'a pas été importé, avec quoi faire. */
export function MissingImports({ items }: { items: MissingImport[] }) {
  if (!items.length) return null;
  const list = (kind: MissingImport["kind"][], text: string) => {
    const own = items.filter((item) => kind.includes(item.kind));
    return own.length > 0 && (
      <div>
        <p className="font-medium">{text}</p>
        <ul>
          {own.slice(0, VISIBLE).map((item) => <li key={item.name} className="break-words" title={item.from.join("\n")}>{item.name} <span className="opacity-80">(pour {base(item.from[0])}{item.from.length > 1 ? "…" : ""})</span></li>)}
          {own.length > VISIBLE && <li>et {own.length - VISIBLE} de plus</li>}
        </ul>
      </div>
    );
  };
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-2">
        {list(["file"], "Fichiers manquants, à ajouter :")}
        {list(["style"], "Styles à compiler en .css :")}
        {list(["image"], "Images qui ne s’afficheront pas :")}
        {list(["package"], "Paquets non fournis, à inclure dans une version construite (bundle) :")}
      </div>
    </div>
  );
}
