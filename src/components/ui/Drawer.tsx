// src/components/ui/Drawer.tsx — Cadence 2.0 C10 Floating Slide-Over Drawer / Mobile Bottom Sheet
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  width = 340,
  modal = false,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string | undefined;
  width?: 340 | 420;
  modal?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {modal && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[var(--z-drawer)]"
          style={{ backgroundColor: "var(--bg-scrim)" }}
          onClick={onClose}
        />
      )}
      <aside
        role="complementary"
        aria-label={title}
        className={cn(
          "fixed z-[var(--z-drawer)] flex flex-col border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-drawer)]",
          "md:top-0 md:right-0 md:h-screen md:border-l",
          "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85vh] max-md:rounded-t-[14px] max-md:border-t",
        )}
        style={{ width: undefined }}
      >
        <div
          className="flex flex-col h-full w-full"
          style={{ maxWidth: "100vw", width: width === 420 ? "min(420px, 100vw)" : "min(340px, 100vw)" }}
        >
          {/* Mobile drag pill */}
          <div className="md:hidden flex justify-center pt-2 pb-1">
            <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
          </div>

          {/* Sticky Header */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5">
            <div className="min-w-0">
              <h2 className="type-h3 m-0 truncate text-[var(--text-ink)]">{title}</h2>
              {subtitle && (
                <p className="m-0 truncate text-[12px] text-[var(--text-muted)]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5">{children}</div>

          {/* Pinned Footer */}
          {footer && (
            <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
