// src/components/ui/Drawer.tsx — design system v3 Drawer primitive
//
// A right-hand slide-over on desktop, a bottom sheet on mobile. The API is
// the one callers already use; the width is a class, not an inline number.
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "./useFocusTrap";
import { IconButton } from "./IconButton";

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
      {modal && <div aria-hidden="true" className="cd-drawer__scrim" onClick={onClose} />}
      <aside
        ref={panelRef}
        tabIndex={-1}
        role={modal ? "dialog" : "complementary"}
        aria-modal={modal ? "true" : undefined}
        aria-label={title}
        className={cn("cd-drawer m-page-enter", width === 420 ? "cd-drawer--lg" : "cd-drawer--md")}
      >
        <div className="cd-drawer__panel">
          <div className="cd-drawer__header">
            <div className="min-w-0">
              <h2 className="cd-drawer__title">{title}</h2>
              {subtitle && <p className="cd-drawer__subtitle">{subtitle}</p>}
            </div>
            <IconButton label="Close inspector" size="sm" variant="ghost" onClick={onClose}>
              <X size={18} />
            </IconButton>
          </div>

          <div className="cd-drawer__body">{children}</div>

          {footer && <div className="cd-drawer__footer">{footer}</div>}
        </div>
      </aside>
    </>
  );
}
