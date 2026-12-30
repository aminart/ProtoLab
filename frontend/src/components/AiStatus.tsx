import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Square } from "lucide-react";
import { elapsed, stopAi, tellAi, useAiCallAt, useHiddenAiCall, type AiCall, type AiPlace } from "../lib/aiCalls";

/** Ce que fait le modèle, depuis combien de temps, et de quoi l'arrêter. */
function Status({ call }: { call: AiCall }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { text, hint, trouble } = tellAi(call.activity);
  return (
    <div className="flex items-start gap-2 text-[13px] leading-normal text-ink-body">
      {trouble ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden /> : <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-ink-muted" aria-hidden />}
      <div className="min-w-0 flex-1">
        <p className={trouble ? "font-medium text-warning-text" : ""}>{call.stopping ? "Arrêt de la demande…" : text}</p>
        {hint && !call.stopping && <p className="mt-0.5 text-xs text-ink-muted" role="status">{hint}</p>}
      </div>
      <span className="shrink-0 tabular-nums text-ink-muted">{elapsed(Math.max(0, Math.round((now - call.started) / 1000)))}</span>
      <button type="button" className="inline-flex shrink-0 items-center gap-1 font-medium text-accent hover:underline disabled:opacity-50" disabled={call.stopping} onClick={() => void stopAi(call.id)}>
        <Square className="h-3 w-3" aria-hidden />
        Arrêter
      </button>
    </div>
  );
}

/** À l'endroit où la demande a été faite. */
export function AiStatus({ place }: { place: AiPlace }) {
  const call = useAiCallAt(place);
  return call && <Status key={call.id} call={call} />;
}

/** En bas de l'écran, pour une demande qu'aucun endroit ne montre. */
export function AiStatusCard() {
  const call = useHiddenAiCall();
  return call && (
    <div className="pointer-events-auto rounded-xl border border-line bg-surface p-3 shadow-lg" aria-label="Demande à l’IA en cours" role="group">
      <Status key={call.id} call={call} />
    </div>
  );
}
