// src/components/ui/Modal.tsx — design system v3 Modal primitive
//
// 24px radius on the panel, scrim behind, focus trapped. The API is the one
// callers already use.
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "./useFocusTrap";
import { IconButton } from "./IconButton";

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
      className="cd-modal"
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
          "cd-modal__panel m-card-enter",
          size === "wide" && "cd-modal__panel--wide",
        )}
      >
        <div className="cd-modal__header">
          <div className="min-w-0">
            <h2 id={titleId} className="cd-modal__title">
              {title}
            </h2>
            {description && (
              <p id={descId} className="cd-modal__description">
                {description}
              </p>
            )}
          </div>
          <IconButton label="Close dialog" size="sm" variant="ghost" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>

        {children && <div className="cd-modal__body">{children}</div>}

        {footer && <div className="cd-modal__footer">{footer}</div>}
      </div>
    </div>
  );
}
