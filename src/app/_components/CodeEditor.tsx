"use client";

import { useEffect, useRef } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

export type EditorLanguage = "python" | "cpp" | "java" | "go" | "sql";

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
  const ariaCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const ariaLabelRef = useRef(ariaLabel);
  const minHeightRef = useRef(minHeight);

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
        syntaxHighlighting(cadenceHighlightStyle),
        langCompartmentRef.current.of([]),
        cadenceEditorTheme,
        EditorView.theme({ ".cm-content": { minHeight: `${minHeightRef.current}px` } }),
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

  return <div ref={hostRef} data-testid="codemirror-editor" />;
}
