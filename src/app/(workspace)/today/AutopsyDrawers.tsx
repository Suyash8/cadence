"use client";

import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { SimpleMarkdown } from "@/components/ui/SimpleMarkdown";

export interface AutopsyTarget {
  skillId: string;
  skillName: string;
  topic: string;
  userCode?: string;
  difficultyLabel?: "easy" | "medium" | "hard";
}

export interface AutopsyMiss extends AutopsyTarget {
  itemId: string;
  itemTitle: string;
}

export type AutopsyResult = {
  bundle: {
    bundle_version: 2;
    prompt_id: string;
    dsa_problems: Array<{
      id: string;
      title: string;
      statement_md: string;
      constraints: string[];
    }>;
  };
  hints: string[];
  complexityTarget: { time: string; space: string };
};

interface Props {
  pickerOpen: boolean;
  onClosePicker: () => void;
  miss: AutopsyMiss | null;
  busy: boolean;
  onRun: (target: AutopsyTarget) => void;
  recentMissSkills: Array<{ skillId: string; skillName: string; tag: string; daysAgo: number }>;
  resultOpen: boolean;
  onCloseResult: () => void;
  result: AutopsyResult | null;
  saving: boolean;
  writing: { skillName: string; topic: string } | null;
  onAdd: () => void;
}

/** The two mistake-autopsy panels: choosing a miss, and reading the drill written for it. */
export function AutopsyDrawers({
  pickerOpen,
  onClosePicker,
  miss,
  busy,
  onRun,
  recentMissSkills,
  resultOpen,
  onCloseResult,
  result,
  saving,
  writing,
  onAdd,
}: Props) {
  return (
    <>
      {/* AI Mistake Autopsy — the discoverable entry point (works even for a miss from an
          earlier item, so the feature is reachable without knowing it exists) */}
      <Drawer
        open={pickerOpen}
        onClose={onClosePicker}
        title="AI Mistake Autopsy"
        subtitle="Turn a miss into a targeted fix drill"
        width={420}
        modal
      >
        <div className="space-y-4 text-caption leading-normal text-ink-soft">
          <p className="m-0">
            Pick a miss and Cadence generates a drill on the exact skill that slipped, with the fix
            pattern, progressive hints, and complexity targets. Add it straight to Practice.
          </p>
          {miss ? (
            <div className="space-y-2 rounded-sm border border-action bg-sunk p-3">
              <div className="type-micro text-action-text">Just missed</div>
              <div className="text-caption font-semibold text-ink">{miss.itemTitle}</div>
              <div className="text-caption text-ink-muted">{miss.skillName}</div>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                disabled={busy}
                onClick={() => onRun(miss)}
              >
                Run autopsy on this miss
              </Button>
            </div>
          ) : null}
          {recentMissSkills.length > 0 ? (
            <div className="space-y-2">
              <div className="type-micro text-ink-muted">Recent misses</div>
              {recentMissSkills.map((row) => (
                <button
                  key={row.skillId}
                  type="button"
                  onClick={() =>
                    onRun({
                      skillId: row.skillId,
                      skillName: row.skillName,
                      topic: row.skillName,
                    })
                  }
                  className="flex w-full items-center justify-between gap-2 rounded-sm border border-line bg-sunk px-3 py-2 text-left hover:border-line-strong hover:bg-sunk cursor-pointer"
                >
                  <span className="min-w-0 truncate font-medium text-ink">{row.skillName}</span>
                  <span className="shrink-0 font-mono text-micro text-ink-muted">
                    {row.tag.replace(/_/g, " ")} ·{" "}
                    {row.daysAgo === 0 ? "today" : `${row.daysAgo}d ago`}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {!miss && recentMissSkills.length === 0 ? (
            <div className="rounded-md border border-line bg-sunk px-4 py-4">
              <p className="m-0 text-caption font-semibold text-ink">Nothing to autopsy yet</p>
              <p className="m-0 mt-1 text-caption leading-normal text-ink-soft">
                Grade a drill or a recall card <strong>Again</strong>, or tap &quot;I don&apos;t
                know&quot;, and it shows up here.
              </p>
            </div>
          ) : null}
          <p className="m-0 text-micro text-ink-muted">
            Mistake autopsies are included in Pro, 40 a month, and Elite, 150 a month.
          </p>
        </div>
      </Drawer>

      {/* AI Mistake Autopsy Drawer */}
      <Drawer
        open={resultOpen}
        onClose={onCloseResult}
        title={result?.bundle.dsa_problems[0]?.title ?? "Mistake autopsy"}
        subtitle="A drill for the mistake you just made"
        width={420}
        modal
        footer={
          <Button
            variant="primary"
            className="w-full"
            loading={saving}
            disabled={!result || saving}
            onClick={() => onAdd()}
          >
            Add to Practice
          </Button>
        }
      >
        {writing && (
          <div aria-busy="true" className="space-y-3">
            <span role="status" className="sr-only">
              Writing your autopsy for {writing.skillName}
            </span>
            <p className="m-0 text-caption font-medium text-ink">
              Writing your autopsy for {writing.skillName}...
            </p>
            <p className="m-0 text-micro text-ink-muted">
              {writing.topic}. This takes a few seconds.
            </p>
            <div className="cadence-skeleton h-4 w-4/5" />
            <div className="cadence-skeleton h-4 w-3/5" />
            <div className="cadence-skeleton h-20 w-full" />
            <div className="cadence-skeleton h-4 w-2/3" />
          </div>
        )}
        {result?.bundle.dsa_problems[0] && (
          <div className="space-y-4 text-caption leading-normal text-ink-soft">
            <SimpleMarkdown markdown={result.bundle.dsa_problems[0].statement_md} />
            <div className="rounded-sm border border-line bg-sunk p-3 font-mono text-caption space-y-1">
              <div className="type-micro text-ink-muted">Complexity</div>
              <div>Time: {result.complexityTarget.time}</div>
              <div>Space: {result.complexityTarget.space}</div>
            </div>
            {result.hints.length > 0 && (
              <div className="space-y-2">
                <div className="type-micro text-ink-muted">Hints</div>
                <ol className="m-0 list-decimal space-y-1.5 pl-4">
                  {result.hints.map((hint, idx) => (
                    <li key={`autopsy-hint-${idx}`}>{hint}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
}
