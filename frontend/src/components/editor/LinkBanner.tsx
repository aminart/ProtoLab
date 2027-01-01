import { useState } from "react";
import { Cable, X } from "lucide-react";
import { plural } from "../../lib/files";

/** Après un import, au-dessus de l'écran : les liens que ProtoLab propose, à voir ou à accepter d'un coup. */
export function LinkBanner({ count, onSee, onAccept, onClose }: {
  /** Links offered. None: the screens are not linked at all, and nothing was found. */
  count: number;
  onSee: () => void;
  onAccept: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <section aria-label="Liens proposés" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-accent-soft px-4 py-2 text-sm text-ink sm:px-6">
      <Cable className="h-4 w-4 shrink-0 text-accent" aria-hidden />
      <p className="min-w-0 flex-1" role="status">{count ? `${plural(count, "lien proposé", "liens proposés")} entre vos écrans` : "Vos écrans ne sont pas encore reliés entre eux"}</p>
      <button type="button" className="btn-ghost btn-sm" onClick={onSee}>{count ? "Voir" : "Les relier"}</button>
      {count > 0 && (
        <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => {
          setBusy(true);
          void onAccept().finally(() => setBusy(false));
        }}>Tout accepter</button>
      )}
      <button type="button" className="nn-icon-btn -mr-2" aria-label="Plus tard" title="Plus tard" onClick={onClose}><X className="h-4 w-4" aria-hidden /></button>
    </section>
  );
}
