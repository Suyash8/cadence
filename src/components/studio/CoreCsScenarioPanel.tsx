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
          className="rounded-sm bg-sunk px-1.5 py-0.5 font-mono text-caption text-ink"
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
      <div className="mx-auto max-w-260 border-t-2 border-ink pt-5">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="info">Core CS · recall</Badge>
              <span className="font-mono-tabular text-micro text-ink-muted">{skillName}</span>
            </div>

            <h1 className="type-h2 m-0 text-ink leading-normal">
              {renderInlineMarkdown(card.prompt)}
            </h1>

            <div className="space-y-1.5">
              <label
                htmlFor="cs-recall-anchor"
                className="block text-caption font-medium text-ink-muted"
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
                className="w-full rounded-sm border border-line-strong bg-card px-3 py-2 text-body text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink focus:bg-ground"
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
                <Kbd className="border-ground/30 text-ground">Space</Kbd>
              </Button>
            ) : (
              <div className="space-y-4 border-t border-line pt-5">
                <div className="space-y-1.5">
                  <div className="type-micro">What a good answer covers</div>
                  <p className="m-0 text-body leading-normal text-ink-soft">
                    {renderInlineMarkdown(card.answer)}
                  </p>
                </div>

                {card.key_points.length > 0 && (
                  <div className="space-y-2">
                    <div className="type-micro">
                      Key points ({checkedPoints.length}/{card.key_points.length})
                    </div>
                    <div className="border-t border-line">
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
                            className={`flex w-full items-start gap-2.5 border-0 border-b border-b-line px-3 py-2.5 text-left text-caption cursor-pointer transition-colors ${
                              isChecked
                                ? "border-l-2 border-l-ink bg-sunk text-ink"
                                : "bg-transparent text-ink-soft hover:bg-sunk"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
                                isChecked
                                  ? "border-ink bg-ink text-ground"
                                  : "border-line-strong bg-transparent"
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
          <aside className="lg:col-span-4 lg:border-l lg:border-line lg:pl-6">
            <div className="type-micro border-b border-line pb-2">Facts</div>
            <dl className="m-0 divide-y divide-line">
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Skill</dt>
                <dd className="m-0 font-mono-tabular text-caption text-ink text-right">
                  {skillName}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Domain</dt>
                <dd className="m-0 font-mono-tabular text-caption text-ink">
                  Core CS
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2 py-2">
                <dt className="type-micro">Checkpoints</dt>
                <dd className="m-0 font-mono-tabular text-caption text-ink">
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
