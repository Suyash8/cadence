"use client";

import React from "react";

/**
 * Lightweight, XSS-safe Markdown renderer for DSA problem statements & micro-lessons.
 * Renders headings, code fences, inline code, bullet lists, and bold text cleanly.
 * Never uses dangerouslySetInnerHTML.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const rx = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\$[^$]+\$|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let seg = 0;

  while ((match = rx.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`${keyPrefix}-${seg++}`}
          className="rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[12px] text-[var(--text-ink)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`${keyPrefix}-${seg++}`} className="font-semibold text-[var(--text-ink)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && !token.startsWith("**")) {
      parts.push(
        <em key={`${keyPrefix}-${seg++}`} className="italic text-[var(--text-ink)]">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("[") && token.includes("](") && token.endsWith(")")) {
      const splitIdx = token.indexOf("](");
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      parts.push(
        <a
          key={`${keyPrefix}-${seg++}`}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-[var(--brand-text)] underline hover:opacity-80"
        >
          {label}
        </a>,
      );
    } else if (token.startsWith("$") && token.endsWith("$")) {
      parts.push(
        <span
          key={`${keyPrefix}-${seg++}`}
          className="font-mono text-[12.5px] text-[var(--text-ink)]"
        >
          {token.slice(1, -1)}
        </span>,
      );
    }
    lastIdx = rx.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

export function SimpleMarkdown({ markdown }: { markdown: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.trim().startsWith("```")) {
      const fenceLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        fenceLines.push(lines[i] ?? "");
        i++;
      }
      i++; // skip closing fence
      blocks.push(
        <pre
          key={`code-${i}`}
          className="field m-0 overflow-x-auto p-3 font-mono text-[12px] leading-[1.6] text-[var(--text-ink)]"
        >
          <code>{fenceLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    if (/^###\s+/.test(line)) {
      blocks.push(
        <h4
          key={`h4-${i}`}
          className="m-0 pt-2 text-[13px] font-semibold tracking-tight text-[var(--text-ink)]"
        >
          {renderInline(line.replace(/^###\s+/, ""), `h4-${i}`)}
        </h4>,
      );
      i++;
      continue;
    }

    if (/^#\s+/.test(line)) {
      blocks.push(
        <h2
          key={`h2-${i}`}
          className="m-0 border-b border-[var(--rule-ink)] pb-1.5 pt-2 text-[15px] font-semibold tracking-tight text-[var(--text-ink)]"
        >
          {renderInline(line.replace(/^#\s+/, ""), `h2-${i}`)}
        </h2>,
      );
      i++;
      continue;
    }

    if (/^\d+\.\s+/.test(line.trim())) {
      const olItems: React.ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        const txt = (lines[i] ?? "").trim().replace(/^\d+\.\s+/, "");
        olItems.push(
          <li key={`oli-${i}`} className="leading-[1.55]">
            {renderInline(txt, `oli-${i}`)}
          </li>,
        );
        i++;
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="m-0 list-decimal pl-5 space-y-1 text-[13px] text-[var(--text-secondary)]">
          {olItems}
        </ol>,
      );
      continue;
    }

    if (/^##\s+/.test(line)) {
      blocks.push(
        <h3
          key={`h3-${i}`}
          className="m-0 pt-1 text-[14.5px] font-semibold tracking-tight text-[var(--text-ink)]"
        >
          {renderInline(line.replace(/^##\s+/, ""), `h3-${i}`)}
        </h3>,
      );
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="m-0 list-none space-y-1 pl-0 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
          {items.map((it, idx) => (
            <li key={`li-${i}-${idx}`} className="flex items-baseline gap-2">
              <span aria-hidden="true" className="inline-block h-[1px] w-2 shrink-0 bg-[var(--text-ink)] translate-y-[-3px]" />
              <span>{renderInline(it, `li-${i}-${idx}`)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="m-0 max-w-[72ch] text-[13.5px] leading-[1.62] text-[var(--text-secondary)]">
        {renderInline(line, `p-${i}`)}
      </p>,
    );
    i++;
  }

  return <div className="space-y-2.5">{blocks}</div>;
}
