"use client";

import { Check } from "lucide-react";
import { useRef } from "react";
import { Card } from "@/components/ui/Card";
import { Confetti } from "@/components/ui/Confetti";

interface DrillPassCardProps {
  title: string;
  passedCases: number;
  totalCases: number;
  runtimeMs: number;
}

export function DrillPassCard({ title, passedCases, totalCases, runtimeMs }: DrillPassCardProps) {
  const badgeRef = useRef<HTMLSpanElement>(null);

  return (
    <Card as="section" dense state="success" className="cd-drill-pass">
      <div className="cd-drill-pass__heading">
        <span className="cd-drill-pass__badge" ref={badgeRef} aria-hidden="true">
          <Check size={20} strokeWidth={2.5} />
        </span>
        <div>
          <h2>Drill passed</h2>
          <p>{title}</p>
        </div>
      </div>
      <dl>
        <div>
          <dt>Server tests passed</dt>
          <dd>
            {passedCases}/{totalCases}
          </dd>
        </div>
        <div>
          <dt>Server runtime</dt>
          <dd>{runtimeMs} ms</dd>
        </div>
      </dl>
      <p className="cd-drill-pass__next">Rate the recall below to set your next review.</p>
      <Confetti kind="pass" anchorRef={badgeRef} />
    </Card>
  );
}
