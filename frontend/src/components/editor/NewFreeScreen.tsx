import { useState } from "react";
import { SquarePlus } from "lucide-react";
import { api } from "../../lib/api";
import { useToast } from "../Toasts";
import { BusyButton } from "../ui";
import { SIZES } from "./blocks";

/** « Nouvel écran libre » : son nom et sa taille, puis il s'ouvre pour être composé. Avec `onClose`, le formulaire seul, sans son bouton. */
export function NewFreeScreen({ projectId, llmReady, onCreated, onClose }: { projectId: string; llmReady: boolean; onCreated: (screenId: string) => Promise<void> | void; onClose?: () => void }) {
  const toast = useToast();
  const [opened, setOpened] = useState(false);
  const open = opened || Boolean(onClose);
  const close = () => {
    setOpened(false);
    onClose?.();
  };
  const [name, setName] = useState("");
  const [preset, setPreset] = useState(SIZES[0][0]);
  const [size, setSize] = useState({ width: "390", height: "844" });
  const [busy, setBusy] = useState(false);
  const [wish, setWish] = useState("");

  if (!open) {
    return (
      <button type="button" className="btn-secondary self-start" onClick={() => setOpened(true)}>
        <SquarePlus className="h-4 w-4" aria-hidden />
        Nouvel écran libre
      </button>
    );
  }
  const valid = [size.width, size.height].every((value) => Number(value) >= 200 && Number(value) <= 10000) && Number(size.width) <= 4000;
  return (
    <form
      className="flex w-full max-w-[360px] flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-left"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!valid) return;
        setBusy(true);
        try {
          const view = await api.createFreeScreen(projectId, { name, width: Math.round(Number(size.width)), height: Math.round(Number(size.height)) });
          const created = view.screens.find((item) => item.id === view.created);
          if (created?.screen && wish.trim()) {
            // The screen is there either way: without the model, it opens empty.
            try {
              const { blocks } = await api.describeBlocks(projectId, created.screen, wish);
              await api.saveFreeScreen(projectId, { ...created, blocks });
            } catch (error) {
              toast("error", `L’écran est créé, mais vide : ${(error as Error).message}`);
            }
          }
          close();
          setName("");
          setWish("");
          if (created?.screen) await onCreated(created.screen);
        } catch (error) {
          toast("error", (error as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <input autoFocus aria-label="Nom de l’écran" className="input-area h-9 py-0 text-[13px]" placeholder="Nom de l’écran" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
      {llmReady && <textarea rows={3} aria-label="Ce que l’écran contient" className="input-area text-[13px]" placeholder="Ce qu’il contient (facultatif) : « une liste de demandes avec un filtre »" value={wish} onChange={(event) => setWish(event.target.value)} />}
      <select aria-label="Taille de l’écran" className="input-area h-9 py-0 text-[13px]" value={preset} onChange={(event) => {
        setPreset(event.target.value);
        const chosen = SIZES.find(([label]) => label === event.target.value);
        if (chosen) setSize({ width: String(chosen[1]), height: String(chosen[2]) });
      }}>
        {SIZES.map(([label, width, height]) => <option key={label} value={label}>{label} · {width} × {height}</option>)}
        <option value="">Taille personnalisée</option>
      </select>
      {!preset && (
        <div className="flex items-center gap-2 text-[13px] text-ink-muted">
          <input type="number" aria-label="Largeur en pixels" className="input-area h-9 py-0 text-[13px]" min={200} max={4000} value={size.width} onChange={(event) => setSize({ ...size, width: event.target.value })} />
          ×
          <input type="number" aria-label="Hauteur en pixels" className="input-area h-9 py-0 text-[13px]" min={200} max={10000} value={size.height} onChange={(event) => setSize({ ...size, height: event.target.value })} />
        </div>
      )}
      {!valid && <p className="text-xs text-danger-text">Entre 200 et 4000 de large, 200 et 10000 de haut.</p>}
      <div className="flex gap-2">
        <BusyButton type="submit" className="btn-primary btn-sm" busy={busy} disabled={!valid || busy}>Créer</BusyButton>
        <button type="button" className="btn-ghost btn-sm" onClick={close}>Annuler</button>
      </div>
    </form>
  );
}
