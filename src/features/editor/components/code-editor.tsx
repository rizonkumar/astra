"use client";

import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useRef } from "react";

import { customSetup } from "../extensions/custom-setup";
import { getLanguage } from "../extensions/languages";
import { miniMap } from "../extensions/minimap";
import { quickEdit } from "../extensions/quick-edit";
import { selectionTooltip } from "../extensions/selection-tooltip";
import { suggestion } from "../extensions/suggestion";
import { velaTheme } from "../extensions/theme";
import { useEditorStore } from "../store/use-editor-store";

interface CodeEditorProps {
  fileName: string;
  /** Latest content from the server; applied when the user has no unsaved edits. */
  value: string;
  canSyncRemote: boolean;
  autocompleteEnabled: boolean;
  onChange: (value: string) => void;
}

const aiExtensions = (fileName: string, autocompleteEnabled: boolean) => [
  quickEdit(fileName),
  selectionTooltip(fileName),
  autocompleteEnabled ? suggestion(fileName) : [],
];

export const CodeEditor = ({
  fileName,
  value,
  canSyncRemote,
  autocompleteEnabled,
  onChange,
}: CodeEditorProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const compartments = useRef({
    language: new Compartment(),
    ai: new Compartment(),
  });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    const { setCursor } = useEditorStore.getState();
    const { language, ai } = compartments.current;

    const reportCursor = (state: EditorState) => {
      const { head, from, to } = state.selection.main;
      const line = state.doc.lineAt(head);
      setCursor({ line: line.number, column: head - line.from + 1, selected: to - from });
    };

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          velaTheme,
          customSetup,
          miniMap(),
          language.of(getLanguage(fileName).extension()),
          ai.of(aiExtensions(fileName, autocompleteEnabled)),
          EditorView.contentAttributes.of({ "aria-label": `Editor: ${fileName}` }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged || update.selectionSet) reportCursor(update.state);
            const isLocalEdit = update.transactions.some(
              (tr) => tr.docChanged && !tr.annotation(Transaction.remote),
            );
            if (isLocalEdit) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    reportCursor(view.state);

    return () => {
      view.destroy();
      viewRef.current = null;
      setCursor(null);
    };
    // The view is created once per mounted file (the parent keys by file id);
    // later prop changes are applied through compartments and remote sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: [
        compartments.current.language.reconfigure(getLanguage(fileName).extension()),
        compartments.current.ai.reconfigure(aiExtensions(fileName, autocompleteEnabled)),
      ],
    });
  }, [fileName, autocompleteEnabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !canSyncRemote) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      selection: {
        anchor: Math.min(view.state.selection.main.anchor, value.length),
      },
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value, canSyncRemote]);

  return <div ref={containerRef} className="size-full overflow-hidden" />;
};
