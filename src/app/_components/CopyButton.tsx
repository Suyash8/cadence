"use client";

import { useEffect, useRef, useState } from "react";

let lastAnnouncedCopyMessage = "";

function legacyCopyText(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.insetBlockStart = "0";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

export function CopyButton({
  text,
  label = "Copy",
  ariaLabel,
}: {
  text: string;
  label?: string;
  ariaLabel?: string;
}) {
  const [statusMessage, setStatusMessage] = useState("");
  const [statusState, setStatusState] = useState<"idle" | "copied" | "failed">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy(): Promise<void> {
    if (!text) return;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = legacyCopyText(text);
      }
    } catch {
      ok = legacyCopyText(text);
    }

    let msg = ok ? "Copied" : "Copy failed";
    if (msg === lastAnnouncedCopyMessage) {
      msg = `${msg}\u00A0`;
    }
    lastAnnouncedCopyMessage = msg;

    setStatusMessage("");
    setStatusState(ok ? "copied" : "failed");
    requestAnimationFrame(() => {
      setStatusMessage(msg);
    });

    timerRef.current = setTimeout(() => {
      setStatusState("idle");
      setStatusMessage("");
      timerRef.current = null;
    }, 2000);
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={ariaLabel}
        data-copied={statusState === "copied" ? "" : undefined}
        data-failed={statusState === "failed" ? "" : undefined}
        className="min-w-6 min-h-6 px-3 py-1 text-xs font-medium rounded border cursor-pointer"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-ink)",
        }}
      >
        {label}
      </button>
      <span
        role="status"
        data-visible={statusState !== "idle" ? "true" : "false"}
        className="cadence-copy-status text-xs font-mono-tabular"
        style={{
          color: statusState === "failed" ? "var(--status-weak)" : "var(--status-confirmed)",
        }}
      >
        {statusMessage}
      </span>
    </span>
  );
}
