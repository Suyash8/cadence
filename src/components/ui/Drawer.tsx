// src/components/ui/Drawer.tsx — Cadence 2.0 C10 Floating Slide-Over Drawer / Mobile Bottom Sheet
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "./useFocusTrap";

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
  const panelRef = React.useRef<HTMLElement | null>(null);
  useFocusTrap(open, panelRef, onClose, { trapFocus: modal });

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
        ref={panelRef}
        tabIndex={-1}
        role={modal ? "dialog" : "complementary"}
        aria-modal={modal ? "true" : undefined}
        aria-label={title}
        className={cn(
          "fixed z-[var(--z-drawer)] flex flex-col border-[var(--rule-ink)] bg-[var(--bg-elevated)]",
          "md:top-0 md:right-0 md:h-screen md:border-l",
          "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85vh] max-md:rounded-t-[4px] max-md:border-t",
        )}
        style={{ width: undefined }}
      >
        <div
          className="flex flex-col h-full w-full"
          style={{ maxWidth: "100vw", width: width === 420 ? "min(420px, 100vw)" : "min(340px, 100vw)" }}
        >
          {/* Sticky Header */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--rule-ink)] px-5">
            <div className="min-w-0">
              <h2 className="type-h2 m-0 truncate text-[var(--text-ink)]">{title}</h2>
              {subtitle && (
                <p className="m-0 truncate text-[12px] text-[var(--text-muted)]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5">{children}</div>

          {/* Pinned Footer */}
          {footer && (
            <div className="shrink-0 border-t border-[var(--rule-ink)] bg-[var(--bg-surface)] px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
