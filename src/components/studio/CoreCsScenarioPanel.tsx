// src/components/studio/CoreCsScenarioPanel.tsx — Extracted Core CS Active Recall Studio Mode
"use client";

import { Check } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import type { FsrsGrade, FsrsPreviewOption } from "@/lib/ux/fsrsPreview";
import type { CoreCsCardDto } from "@/app/_components/WorkspaceContext";
import { FsrsBar } from "./FsrsBar";

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded-[4px] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--text-ink)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function CoreCsScenarioPanel({
  card,
  skillName,
  fsrsOptions,
  busy,
  onRate,
}: {
  card: CoreCsCardDto;
  skillName: string;
  fsrsOptions: FsrsPreviewOption[];
  busy: boolean;
  onRate: (grade: FsrsGrade) => void;
}) {
  const [scratch, setScratch] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [checkedPoints, setCheckedPoints] = useState<number[]>([]);

  useEffect(() => {
    setScratch("");
    setRevealed(false);
    setCheckedPoints([]);
  }, [card.id]);

  useEffect(() => {
    if (revealed) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,.cm-editor")
      ) {
        return;
      }
      if (e.code === "Space" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setRevealed(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-8">
      <div className="mx-auto max-w-[720px] rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] overflow-hidden">
        <div className="p-7 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="info">Core CS · Active Recall</Badge>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">{skillName}</span>
          </div>

          <h1 className="type-h2 m-0 text-[var(--text-ink)] leading-[1.45]">
            {renderInlineMarkdown(card.prompt)}
          </h1>

          <div className="space-y-1.5">
            <label
              htmlFor="cs-recall-anchor"
              className="block text-[12px] font-medium text-[var(--text-muted)]"
            >
              Write your 1-sentence anchor before revealing (optional)
            </label>
            <textarea
              id="cs-recall-anchor"
              rows={2}
              value={scratch}
              onChange={(e) => setScratch(e.target.value)}
              onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
          }}
          placeholder="Press Esc to blur, then Space to reveal rubric..."
              className="w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-fill)]"
            />
          </div>

          {!revealed ? (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => setRevealed(true)}
            >
              Reveal Rubric
              <Kbd className="bg-white/15 border-white/25 text-white">Space</Kbd>
            </Button>
          ) : (
            <div className="space-y-4 border-t border-[var(--border-hairline)] pt-5">
              <div className="space-y-1.5">
                <div className="type-micro text-[var(--brand-text)]">STRUCTURED RUBRIC</div>
                <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">
                  {renderInlineMarkdown(card.answer)}
                </p>
              </div>

              {card.key_points.length > 0 && (
                <div className="space-y-2">
                  <div className="type-micro text-[var(--text-muted)]">
                    CHECKPOINTS HIT ({checkedPoints.length}/{card.key_points.length})
                  </div>
                  <div className="space-y-1.5">
                    {card.key_points.map((pt, idx) => {
                      const isChecked = checkedPoints.includes(idx);
                      return (
                        <button
                          key={pt}
                          type="button"
                          onClick={() =>
                            setCheckedPoints((prev) =>
                              prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx],
                            )
                          }
                          className={`flex w-full items-start gap-2.5 rounded-[6px] border px-3 py-2 text-left text-[13px] cursor-pointer ${
                            isChecked
                              ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--text-ink)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                              isChecked
                                ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed)] text-white"
                                : "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                            }`}
                          >
                            {isChecked && <Check size={11} strokeWidth={2.5} />}
                          </span>
                          <span>{renderInlineMarkdown(pt)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {revealed && <FsrsBar options={fsrsOptions} disabled={busy} onRate={onRate} />}
      </div>
    </div>
  );
}
