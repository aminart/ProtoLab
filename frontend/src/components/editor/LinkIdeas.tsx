import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { api } from "../../lib/api";
import { plural } from "../../lib/files";
import type { LinkIdea } from "../../lib/types";
import type { Model } from "../../player/types";
import { useToast } from "../Toasts";

/**
 * Après un import : les éléments qui semblent cliquables et ne mènent nulle part, avec l'écran que
 * ProtoLab propose. On décoche, on change l'écran, on relie tout d'un clic.
 */
export function LinkIdeas({ projectId, model, ideas, onDone, onClose }: { projectId: string; model: Model; ideas: LinkIdea[]; onDone: () => Promise<void> | void; onClose: () => void }) {
  const toast = useToast();
  const main = useRef<HTMLButtonElement>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [targets, setTargets] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    main.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const groups = useMemo(() => {
    const found = new Map<string, number[]>();
    ideas.forEach((idea, index) => found.set(idea.screen, [...(found.get(idea.screen) ?? []), index]));
    return [...found];
  }, [ideas]);
  const name = (id: string) => model.screens.find((screen) => screen.id === id)?.name ?? id;
  const count = ideas.length - off.size;

  const apply = async () => {
    setBusy(true);
    try {
      const links = ideas.map((idea, index) => ({ screen: idea.screen, node: idea.node, target: targets[index] ?? idea.target })).filter((_, index) => !off.has(index));
      if (links.length) {
        const { linked } = await api.acceptLinkIdeas(projectId, links);
        toast("success", `${plural(linked, "lien ajouté", "liens ajoutés")}.`);
      }
      await onDone();
    } catch (error) {
      toast("error", (error as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" role="dialog" aria-modal="true" aria-labelledby="ideas-title">
      <div className="card flex max-h-[88vh] w-full max-w-[640px] flex-col overflow-hidden shadow-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 id="ideas-title" className="text-[17px] font-bold text-ink">Relier vos écrans ?</h2>
          <p className="hint mt-1">Ces éléments ne mènent nulle part. Voici où ils pourraient mener.</p>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
          {groups.map(([screen, items]) => (
            <section key={screen} aria-label={name(screen)}>
              <h3 className="text-sm font-semibold text-ink">{name(screen)}</h3>
              {items.map((index) => {
                const idea = ideas[index];
                const on = !off.has(index);
                return (
                  <div key={index} className="mt-2 flex items-center gap-2.5 text-[13px]">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input type="checkbox" className="h-4 w-4 shrink-0" checked={on} onChange={() => setOff((now) => {
                        const next = new Set(now);
                        if (!next.delete(index)) next.add(index);
                        return next;
                      })} />
                      <span className={`truncate font-medium ${on ? "text-ink" : "text-ink-subtle"}`} title={`${idea.label} : ${idea.reason}`}>{idea.label}</span>
                    </label>
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
                    <select className="input-area h-9 w-[45%] shrink-0 py-0 text-[13px]" aria-label={`Où mène « ${idea.label} »`} disabled={!on} value={targets[index] ?? idea.target}
                      onChange={(event) => setTargets({ ...targets, [index]: event.target.value })}>
                      <option value="back">Écran précédent</option>
                      {model.screens.filter((item) => item.id !== idea.screen).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Plus tard</button>
          <button ref={main} type="button" className="btn-primary btn-sm" disabled={busy || !count} onClick={() => void apply()}>{`Relier et essayer (${count})`}</button>
        </div>
      </div>
    </div>
  );
}
