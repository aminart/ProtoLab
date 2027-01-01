import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AiStatusCard } from "./AiStatus";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

type ToastTone = "success" | "error" | "info";
/** What the message lets one do at once: « Annuler » after a deletion. */
interface ToastAction {
  label: string;
  run: () => void;
}
interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
  actions: ToastAction[];
}

const ToastContext = createContext<(tone: ToastTone, message: string, action?: ToastAction | ToastAction[]) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const STYLES: Record<ToastTone, { icon: typeof Info; className: string }> = {
  success: { icon: CheckCircle2, className: "text-success" },
  error: { icon: AlertCircle, className: "text-danger-text" },
  info: { icon: Info, className: "text-accent" },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);

  const push = useCallback(
    (tone: ToastTone, message: string, action?: ToastAction | ToastAction[]) => {
      const actions = action ? [action].flat() : [];
      const id = Date.now() + Math.random();
      // Stopping a request to the AI is a choice, not a failure.
      if (message.includes("Demande arrêtée")) tone = "info";
      setToasts((current) => [...current, { id, tone, message, actions }]);
      window.setTimeout(() => dismiss(id), actions.length > 1 ? 20000 : tone === "error" || actions.length ? 10000 : 4000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-[88px] right-4 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        <AiStatusCard />
        {toasts.map((toast) => {
          const { icon: Icon, className } = STYLES[toast.tone];
          return (
            <div key={toast.id} className="pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface p-3 shadow-lg">
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${className}`} aria-hidden />
              <div className={`flex min-w-0 flex-1 gap-x-4 gap-y-1 ${toast.actions.length > 1 ? "flex-wrap" : ""}`}>
                <p className={`text-sm text-ink-body ${toast.actions.length > 1 ? "basis-full" : "flex-1"}`}>{toast.message}</p>
                {toast.actions.map((action) => (
                  <button key={action.label} type="button" className="min-h-[24px] shrink-0 text-sm font-bold text-accent hover:underline" onClick={() => { dismiss(toast.id); action.run(); }}>
                    {action.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => dismiss(toast.id)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-subtle hover:text-ink-body" aria-label="Fermer">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
