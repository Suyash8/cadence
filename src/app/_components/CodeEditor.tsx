"use client";

import { useEffect, useRef, useState } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { Code2, RotateCcw } from "lucide-react";

export type EditorLanguage = "python" | "cpp" | "java" | "go" | "sql";

const LANGUAGE_LABELS: Record<EditorLanguage, string> = {
  python: "Python 3",
  cpp: "C++",
  java: "Java",
  go: "Go",
  sql: "PostgreSQL",
};

async function loadLanguageExtension(lang: EditorLanguage): Promise<Extension> {
  switch (lang) {
    case "cpp": {
      const { cpp } = await import("@codemirror/lang-cpp");
      return cpp();
    }
    case "java": {
      const { java } = await import("@codemirror/lang-java");
      return java();
    }
    case "go": {
      const { go } = await import("@codemirror/lang-go");
      return go();
    }
    case "sql": {
      const { sql } = await import("@codemirror/lang-sql");
      return sql();
    }
    default: {
      const { python } = await import("@codemirror/lang-python");
      return python();
    }
  }
}

const cadenceHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword], color: "var(--syn-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-number)" },
  {
    tag: [t.comment, t.lineComment, t.blockComment],
    color: "var(--syn-comment)",
    fontStyle: "italic",
  },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--syn-fn)" },
]);

function makeEditorTheme(fontSizePx: number, minHeightPx: number): Extension {
  return EditorView.theme({
    "&": {
      backgroundColor: "var(--bg-canvas)",
      color: "var(--text-ink)",
      fontFamily: "var(--font-mono)",
      fontSize: `${fontSizePx}px`,
      lineHeight: "1.6",
    },
    ".cm-content": {
      padding: "12px 10px",
      minHeight: `${minHeightPx}px`,
      caretColor: "var(--accent-text)",
    },
    ".cm-gutters": {
      backgroundColor: "var(--bg-surface)",
      color: "var(--text-muted)",
      borderRight: "1px solid var(--border-subtle)",
      minWidth: "2.5rem",
    },
    ".cm-activeLine": {
      backgroundColor: "var(--bg-subtle)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "var(--bg-subtle)",
      color: "var(--text-ink)",
      fontWeight: "600",
    },
    ".cm-matchingBracket": {
      backgroundColor: "var(--brand-soft)",
      outline: "1px solid var(--accent-text)",
      borderRadius: "2px",
    },
    "&.cm-focused": {
      outline: "none",
    },
  });
}

export function CodeEditor({
  value,
  language,
  onChange,
  onLanguageChange,
  onReset,
  onRun,
  onSubmit,
  ariaLabel = "Code editor",
  minHeight = 220,
  showToolbar = true,
}: {
  value: string;
  language: EditorLanguage;
  onChange: (nextValue: string) => void;
  onLanguageChange?: (nextLang: EditorLanguage) => void;
  onReset?: () => void;
  onRun?: () => void;
  onSubmit?: () => void;
  ariaLabel?: string;
  minHeight?: number;
  showToolbar?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const ariaCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const onSubmitRef = useRef(onSubmit);
  const valueRef = useRef(value);
  const ariaLabelRef = useRef(ariaLabel);
  const minHeightRef = useRef(minHeight);
  const [fontSize, setFontSize] = useState<13 | 14 | 15>(13);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onRunRef.current = onRun;
  }, [onRun]);

  useEffect(() => {
    onSubmitRef.current = onSubmit;
  }, [onSubmit]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const state = EditorState.create({
      doc: valueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        indentOnInput(),
        history(),
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              if (onRunRef.current) {
                onRunRef.current();
                return true;
              }
              return false;
            },
          },
          {
            key: "Mod-Shift-Enter",
            run: () => {
              if (onSubmitRef.current) {
                onSubmitRef.current();
                return true;
              }
              return false;
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        syntaxHighlighting(cadenceHighlightStyle),
        langCompartmentRef.current.of([]),
        themeCompartmentRef.current.of(makeEditorTheme(13, minHeightRef.current)),
        ariaCompartmentRef.current.of(
          EditorView.contentAttributes.of({ "aria-label": ariaLabelRef.current }),
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: container });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(makeEditorTheme(fontSize, minHeight)),
    });
  }, [fontSize, minHeight]);

  useEffect(() => {
    let active = true;
    void loadLanguageExtension(language).then((ext) => {
      if (!active) return;
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: langCompartmentRef.current.reconfigure(ext),
      });
    });
    return () => {
      active = false;
    };
  }, [language]);

  useEffect(() => {
    ariaLabelRef.current = ariaLabel;
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: ariaCompartmentRef.current.reconfigure(
        EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
      ),
    });
  }, [ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    }
  }, [value]);

  const lineCount = value ? value.split("\n").length : 1;

  return (
    <div className="border border-hairline rounded-lg overflow-hidden bg-canvas focus-within:border-accent transition-colors">
      {showToolbar && (
        <div className="px-3 py-1.5 bg-surface border-b border-hairline flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Code2 size={13} strokeWidth={1.75} className="text-muted" />
            {onLanguageChange ? (
              <select
                aria-label="Editor language"
                value={language}
                onChange={(e) => onLanguageChange(e.target.value as EditorLanguage)}
                className="bg-transparent border-0 text-xs font-medium text-ink cursor-pointer focus:outline-none"
              >
                {(["python", "cpp", "java", "go", "sql"] as const).map((lang) => (
                  <option key={lang} value={lang}>
                    {LANGUAGE_LABELS[lang]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-medium text-ink">{LANGUAGE_LABELS[language]}</span>
            )}
            <span className="text-[11px] font-mono-tabular text-muted">
              {lineCount} {lineCount === 1 ? "line" : "lines"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFontSize((s) => (s === 13 ? 14 : s === 14 ? 15 : 13))}
              title="Cycle editor font size"
              className="px-1.5 py-0.5 rounded text-[11px] font-mono-tabular text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
            >
              {fontSize}px
            </button>
            {onReset && (
              <button
                type="button"
                onClick={onReset}
                title="Reset starter template"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
              >
                <RotateCcw size={11} />
                Reset
              </button>
            )}
          </div>
        </div>
      )}
      <div ref={hostRef} data-testid="codemirror-editor" />
    </div>
  );
}
