"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

export type ToastTone = "neutral" | "success" | "error" | "info" | "warning" | "reward";

export interface ToastInput {
  title: string;
  description?: string | undefined;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastRecord extends ToastInput {
  id: string;
  tone: ToastTone;
}

interface ToastContextValue {
  /** Returns the toast id, so a caller can replace it when the work it announced settles. */
  pushToast: (toast: ToastInput) => string;
  /** Rewrite a toast in place: the press-time message becomes the outcome, one toast, no stack. */
  updateToast: (id: string, patch: Partial<ToastInput>) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      pushToast: () => "",
      updateToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}

function getAccentBarColor(tone: ToastTone): string {
  switch (tone) {
    case "success":
    case "reward":
      return "var(--status-confirmed)";
    case "error":
      return "var(--status-weak)";
    case "warning":
      return "var(--status-provisional)";
    case "info":
      return "var(--brand-fill)";
    default:
      return "var(--border-strong)";
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const seqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleDismiss = useCallback((id: string, durationMs: number) => {
    const existing = timersRef.current.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      timersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
    timersRef.current.set(id, timer);
  }, []);

  const pushToast = useCallback(
    (input: ToastInput): string => {
      const id = `toast-${++seqRef.current}`;
      const tone: ToastTone = input.tone ?? "neutral";
      const durationMs = input.durationMs ?? (tone === "error" ? 4200 : 2800);
      setToasts((prev) => [...prev.slice(-2), { ...input, id, tone }]);
      scheduleDismiss(id, durationMs);
      return id;
    },
    [scheduleDismiss],
  );

  const updateToast = useCallback(
    (id: string, patch: Partial<ToastInput>) => {
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, ...patch, tone: patch.tone ?? t.tone } : t)),
      );
      const tone = patch.tone;
      if (tone) scheduleDismiss(id, tone === "error" ? 4200 : 2800);
    },
    [scheduleDismiss],
  );

  return (
    <ToastContext.Provider value={{ pushToast, updateToast, dismissToast }}>
      {children}
      <div
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-5 right-5 z-toast flex l-toast-width flex-col gap-2"
      >
        {toasts.map((toast) => {
          const isError = toast.tone === "error";
          return (
            <div
              key={toast.id}
              role={isError ? "alert" : "status"}
              aria-live={isError ? "assertive" : "polite"}
              onMouseEnter={() => {
                const t = timersRef.current.get(toast.id);
                if (t) clearTimeout(t);
              }}
              onMouseLeave={() => scheduleDismiss(toast.id, 1800)}
              className="pointer-events-auto relative flex items-start gap-2.5 overflow-hidden rounded-sm border border-line-strong bg-card py-2.5 pl-3.5 pr-3"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-0.5"
                style={{ backgroundColor: getAccentBarColor(toast.tone) }}
              />
              <span className="mt-0.5 shrink-0" style={{ color: getAccentBarColor(toast.tone) }}>
                {toast.tone === "success" ? (
                  <CheckCircle2 size={14} aria-hidden="true" />
                ) : toast.tone === "error" ? (
                  <AlertCircle size={14} aria-hidden="true" />
                ) : (
                  <Info size={14} aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-mono-tabular text-micro font-medium leading-normal text-ink">
                  {toast.title}
                </div>
                {toast.description && (
                  <div className="mt-0.5 text-micro leading-normal text-ink-soft">
                    {toast.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-sunk hover:text-ink bg-transparent border-0 cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
