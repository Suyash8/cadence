"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        if (busy) {
          e.preventDefault();
        }
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        if (open) {
          onCancel();
        }
      }}
    >
      <div className="p-5 space-y-4">
        <div className="space-y-1.5">
          <h2 id={titleId} className="text-base font-semibold m-0">
            {title}
          </h2>
          <p id={descId} className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            {description}
          </p>
        </div>

        {children}

        <form method="dialog" className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
            className="px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer"
            style={
              destructive
                ? {
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--status-weak)",
                    color: "var(--status-weak)",
                  }
                : {
                    backgroundColor: "var(--brand-fill)",
                    borderColor: "var(--brand-fill)",
                    color: "var(--brand-fill-ink)",
                  }
            }
          >
            {busy ? "Working..." : confirmLabel}
          </button>
          <button
            type="submit"
            value="cancel"
            autoFocus
            disabled={busy}
            className="px-3 py-1.5 text-xs font-medium rounded border cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-ink)",
            }}
          >
            {cancelLabel}
          </button>
        </form>
      </div>
    </dialog>
  );
}
