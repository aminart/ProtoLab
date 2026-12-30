import { useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { Model, Screen } from "../../player/types";
import { namesOf, readFormula, readRule, type Names } from "../../player/rules";
import { fold } from "../../player/query";

/** How many continuations show at once. */
const SHOWN = 8;

/** A sentence, or a calculation, with what can follow: written, or built one click after the other. */
export function Sentence({ names, how, value, label, placeholder, action, onDone, onCancel, onCreate }: {
  names: Names;
  how: "rule" | "formula";
  value: string;
  label: string;
  placeholder?: string;
  action: string;
  onDone: (text: string) => void;
  onCancel?: () => void;
  /** Creates the variable a rule gives a value to. */
  onCreate?: (name: string) => Promise<void>;
}) {
  const [text, setText] = useState(value);
  const field = useRef<HTMLTextAreaElement>(null);
  const reading = useMemo(() => (how === "rule" ? readRule(text, names) : readFormula(text, names)), [text, names, how]);
  const known = new Set(names.subjects.flatMap((item) => [item.label, ...item.also]).map(fold));
  // « total = … »: a name nobody knows yet.
  const wanted = how === "rule" && !reading.value ? text.match(/(?:^|alors|sinon|puis|\bet)\s+([\p{L}][\p{L}\p{N} ’'-]{0,30}?)\s*=[^=]*$/u)?.[1] ?? text.match(/^([\p{L}][\p{L}\p{N} ’'-]{0,30}?)\s*=[^=]*$/u)?.[1] : undefined;
  const missing = wanted && !known.has(fold(wanted)) ? wanted : null;
  const done = () => reading.value && onDone(text.trim());
  return (
    <form className="flex flex-col gap-2 rounded-lg bg-surface-2 p-2.5" onSubmit={(event) => { event.preventDefault(); done(); }}>
      <textarea ref={field} rows={how === "rule" ? 3 : 1} autoFocus aria-label={label} placeholder={placeholder} className="input-area min-h-0 py-1.5 text-[13px] leading-snug" value={text}
        onFocus={(event) => event.target.setSelectionRange(text.length, text.length)}
        onChange={(event) => setText(event.target.value.replace(/\n/g, " "))}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); done(); }
          if (event.key === "Escape" && onCancel) { event.stopPropagation(); onCancel(); }
        }} />
      {(reading.next.length > 0 || (missing && onCreate)) && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Suite possible">
          {missing && onCreate && <button type="button" className="rounded-md border border-accent bg-surface px-2 py-1 text-[12px] font-medium text-accent" onClick={() => void onCreate(missing.trim())}>Créer la variable « {missing.trim()} »</button>}
          {reading.next.slice(0, SHOWN).map((item) => (
            <button key={item.text} type="button" className="max-w-full truncate rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink-body hover:border-accent hover:text-accent"
              onClick={() => {
                setText(text.slice(0, item.from) + item.text);
                field.current?.focus();
              }}>
              {item.text.trim()}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-muted" role="status">{text.trim() && !missing ? reading.error : ""}</p>
        {onCancel && <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>Annuler</button>}
        <button type="submit" className="btn-soft btn-sm" disabled={!reading.value}>{action}</button>
      </div>
    </form>
  );
}

/** « Si le motif est Suivi et le montant > 100, alors aller à Confirmation »: read at the click, in order. */
export function Rules({ model, screen, lines, onSet, onCreate }: {
  model: Model;
  screen: Screen;
  lines: string[];
  onSet: (lines: string[]) => Promise<void> | void;
  onCreate: (name: string) => Promise<void>;
}) {
  const names = useMemo(() => namesOf(model, screen), [model, screen]);
  const [open, setOpen] = useState<number | "new" | null>(null);
  const secret = names.subjects.find((item) => item.kind === "typed" && /mot de passe|password|mdp/i.test(item.label));
  return (
    <div className="flex flex-col gap-1.5 text-[12px] text-ink-muted" role="group" aria-label="Règles">
      {lines.map((line, index) => {
        if (open === index) return <Sentence key={index} names={names} how="rule" value={line} label="Règle" action="Enregistrer" onCreate={onCreate} onCancel={() => setOpen(null)}
          onDone={(text) => { setOpen(null); if (text !== line) void onSet(lines.map((item, other) => (other === index ? text : item))); }} />;
        const error = readRule(line, names).error;
        return (
          <div key={index} className="flex items-start gap-1 rounded-lg bg-surface-2 py-1.5 pl-2.5 pr-1">
            <button type="button" className="min-w-0 flex-1 text-left leading-snug text-ink-body hover:text-accent" title="Modifier la règle" onClick={() => setOpen(index)}>
              {line}
              {error && <span className="block text-danger-text">Ne s’applique plus : {error}</span>}
            </button>
            <button type="button" className="nn-icon-btn h-6 w-6 shrink-0" aria-label="Retirer cette règle" title="Retirer cette règle" onClick={() => void onSet(lines.filter((_, other) => other !== index))}><X className="h-3.5 w-3.5" aria-hidden /></button>
          </div>
        );
      })}
      {open === "new"
        ? <Sentence names={names} how="rule" value={secret && !lines.length ? `Si ${secret.label} n’est pas ` : "Si "} label="Règle" action="Ajouter" onCreate={onCreate} onCancel={() => setOpen(null)}
            onDone={(text) => { setOpen(null); void onSet([...lines, text]); }} />
        : <button type="button" className="inline-flex min-h-[30px] items-center gap-1 self-start font-medium text-accent hover:underline" onClick={() => setOpen("new")}><Plus className="h-3.5 w-3.5" aria-hidden />Ajouter une règle</button>}
    </div>
  );
}
