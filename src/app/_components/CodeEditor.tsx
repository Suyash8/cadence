"use client";

import { useEffect, useRef } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { go } from "@codemirror/lang-go";
import { sql } from "@codemirror/lang-sql";

export type EditorLanguage = "python" | "cpp" | "java" | "go" | "sql";

function getLanguageExtension(lang: EditorLanguage) {
  switch (lang) {
    case "cpp":
      return cpp();
    case "java":
      return java();
    case "go":
      return go();
    case "sql":
      return sql();
    default:
      return python();
  }
}

const cadenceEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--bg-surface)",
    color: "var(--text-ink)",
    border: "1px solid var(--border-subtle)",
    borderRadius: "6px",
    fontFamily: "var(--font-mono)",
    fontSize: "13px",
  },
  ".cm-content": {
    padding: "10px 8px",
    minHeight: "220px",
  },
  ".cm-gutters": {
    backgroundColor: "var(--bg-canvas)",
    color: "var(--text-muted)",
    borderRight: "1px solid var(--border-subtle)",
  },
  "&.cm-focused": {
    outline: "2px solid var(--accent-text)",
    outlineOffset: "1px",
  },
});

export function CodeEditor({
  value,
  language,
  onChange,
  ariaLabel = "Code editor",
  minHeight = 220,
}: {
  value: string;
  language: EditorLanguage;
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
  minHeight?: number;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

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
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        langCompartmentRef.current.of(getLanguageExtension(language)),
        cadenceEditorTheme,
        EditorView.theme({ ".cm-content": { minHeight: `${minHeight}px` } }),
        EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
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
    // Initial mount sets up CodeMirror; subsequent language/value changes run via effects below
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langCompartmentRef.current.reconfigure(getLanguageExtension(language)),
    });
  }, [language]);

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

  return <div ref={hostRef} data-testid="codemirror-editor" />;
}
