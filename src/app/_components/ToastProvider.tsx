"use client";

import { AlertCircle, ArrowRight, CheckCircle2, Sparkles, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: "info" | "success" | "error" | "reward";
  badges?: string[];
  action?: ToastAction;
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
  tone: "info" | "success" | "error" | "reward";
}

interface ToastContextValue {
  pushToast: (opts: ToastOptions) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      pushToast: () => {},
      dismissToast: () => {},
    };
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seqRef = useRef(0);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (opts: ToastOptions) => {
      seqRef.current += 1;
      const id = `toast-${seqRef.current}`;
      const tone = opts.tone ?? "info";
      const item: ToastItem = { ...opts, id, tone };
      setToasts((prev) => [...prev.slice(-3), item]);

      const duration =
        opts.durationMs ?? (tone === "reward" ? 6500 : tone === "error" ? 6000 : 4000);
      if (duration > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
    },
    [dismissToast],
  );

  const value = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="fixed bottom-20 right-4 md:bottom-5 md:right-5 z-50 flex flex-col gap-2.5 w-[min(24rem,calc(100vw-2rem))] pointer-events-none"
      >
        {toasts.map((t) => {
          const borderColor =
            t.tone === "error"
              ? "var(--status-weak)"
              : t.tone === "success" || t.tone === "reward"
                ? "var(--status-confirmed)"
                : "var(--border-subtle)";
          const Icon =
            t.tone === "error" ? AlertCircle : t.tone === "reward" ? Sparkles : CheckCircle2;
          const iconColor =
            t.tone === "error"
              ? "var(--status-weak)"
              : t.tone === "success" || t.tone === "reward"
                ? "var(--status-confirmed)"
                : "var(--accent-text)";

          return (
            <div
              key={t.id}
              role={t.tone === "error" ? "alert" : "status"}
              className="cadence-card-elevated p-3.5 pointer-events-auto space-y-2"
              style={{ borderLeft: `3px solid ${borderColor}` }}
            >
              <div className="flex items-start gap-2.5">
                <Icon
                  size={16}
                  strokeWidth={1.75}
                  className="shrink-0 mt-0.5"
                  style={{ color: iconColor }}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-sm font-semibold leading-snug">{t.title}</div>
                  {t.description && (
                    <div className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                      {t.description}
                    </div>
                  )}
                  {t.badges && t.badges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {t.badges.map((b, idx) => (
                        <span
                          key={`${t.id}-b-${idx}`}
                          className="text-xs font-mono-tabular font-medium px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor:
                              t.tone === "reward" ? "var(--confirmed-soft)" : "var(--bg-subtle)",
                            color:
                              t.tone === "reward" ? "var(--status-confirmed)" : "var(--text-ink)",
                          }}
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  )}
                  {t.action && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          t.action?.onClick();
                          dismissToast(t.id);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold cursor-pointer bg-transparent border-0 p-0"
                        style={{ color: "var(--accent-text)" }}
                      >
                        {t.action.label}
                        <ArrowRight size={13} strokeWidth={1.75} />
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="shrink-0 p-0.5 rounded cursor-pointer bg-transparent border-0"
                  style={{ color: "var(--text-muted)" }}
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
