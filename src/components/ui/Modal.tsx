// src/components/ui/Modal.tsx — Cadence 2.0 C09 Modal Dialog & Destructive Confirm
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "./useFocusTrap";

export function Modal({
  open,
  onClose,
  title,
  description,
  size = "confirm",
  dismissOnBackdrop = true,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: "confirm" | "wide";
  dismissOnBackdrop?: boolean;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const titleId = React.useId();
  const descId = React.useId();
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, panelRef, onClose, { trapFocus: true });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--bg-scrim)" }}
      onMouseDown={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn(
          "w-full rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] overflow-hidden",
          size === "wide" ? "max-w-[520px]" : "max-w-[440px]",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--rule-ink)] px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="type-h2 m-0 text-[var(--text-ink)]">
              {title}
            </h2>
            {description && (
              <p
                id={descId}
                className="mt-1 mb-0 text-[13px] leading-[1.5] text-[var(--text-secondary)]"
              >
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] bg-transparent cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {children && (
          <div className="px-5 py-4 text-[13.5px] text-[var(--text-secondary)]">{children}</div>
        )}

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--rule-ink)] bg-[var(--bg-surface)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
