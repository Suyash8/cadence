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
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
      <div className="mx-auto max-w-[1040px] border-t-2 border-[var(--text-ink)] pt-5">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="info">Core CS · recall</Badge>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">{skillName}</span>
            </div>

            <h1 className="type-h2 m-0 text-[var(--text-ink)] leading-[1.45]">
              {renderInlineMarkdown(card.prompt)}
            </h1>

            <div className="space-y-1.5">
              <label
                htmlFor="cs-recall-anchor"
                className="block text-[12px] font-medium text-[var(--text-muted)]"
              >
                One sentence to remember it by (optional)
              </label>
              <textarea
                id="cs-recall-anchor"
                rows={2}
                value={scratch}
                onChange={(e) => setScratch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.blur();
                }}
                placeholder="Esc leaves the box. Space reveals the answer."
                className="w-full rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[13.5px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--text-ink)] focus:bg-[var(--bg-canvas)]"
              />
            </div>

            {!revealed ? (
              <Button
                variant="primary"
                size="lg"
                className="w-full h-10"
                onClick={() => setRevealed(true)}
              >
                Reveal answer
                <Kbd className="border-[var(--bg-canvas)]/30 text-[var(--bg-canvas)]">Space</Kbd>
              </Button>
            ) : (
              <div className="space-y-4 border-t border-[var(--rule-ink)] pt-5">
                <div className="space-y-1.5">
                  <div className="type-micro">What a good answer covers</div>
                  <p className="m-0 text-[13.5px] leading-[1.62] text-[var(--text-secondary)]">
                    {renderInlineMarkdown(card.answer)}
                  </p>
                </div>

                {card.key_points.length > 0 && (
                  <div className="space-y-2">
                    <div className="type-micro">
                      Key points ({checkedPoints.length}/{card.key_points.length})
                    </div>
                    <div className="border-t border-[var(--rule-ink)]">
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
                            className={`flex w-full items-start gap-2.5 border-0 border-b border-b-[var(--border-subtle)] px-3 py-2.5 text-left text-[13px] cursor-pointer transition-colors ${
                              isChecked
                                ? "border-l-2 border-l-[var(--text-ink)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                                : "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-[2px] border ${
                                isChecked
                                  ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--bg-canvas)]"
                                  : "border-[var(--border-strong)] bg-transparent"
                              }`}
                            >
                              {isChecked && <Check size={10} strokeWidth={2.5} />}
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

          {/* Right Column: Instrument Facts Table */}
          <aside className="lg:col-span-4 lg:border-l lg:border-[var(--rule-ink)] lg:pl-6">
            <div className="type-micro border-b border-[var(--rule-ink)] pb-2">Facts</div>
            <dl className="m-0 divide-y divide-[var(--border-subtle)]">
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Skill</dt>
                <dd className="m-0 font-mono-tabular text-[12px] text-[var(--text-ink)] text-right">
                  {skillName}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Domain</dt>
                <dd className="m-0 font-mono-tabular text-[12px] text-[var(--text-ink)]">
                  Core CS
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Checkpoints</dt>
                <dd className="m-0 font-mono-tabular text-[12px] text-[var(--text-ink)]">
                  {card.key_points.length}
                </dd>
              </div>
            </dl>
          </aside>
        </div>

        {revealed && (
          <div className="mt-6">
            <FsrsBar options={fsrsOptions} disabled={busy} onRate={onRate} />
          </div>
        )}
      </div>
    </div>
  );
}
