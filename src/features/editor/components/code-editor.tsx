"use client";

import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";

import type { Id } from "../../../../convex/_generated/dataModel";
import { customSetup } from "../extensions/custom-setup";
import {
  getLanguage,
  getLoadedLanguage,
  loadLanguage,
} from "../extensions/languages";
import { editorPreferences } from "../extensions/preferences";
import { nextEdit } from "../extensions/next-edit";
import { quickEdit } from "../extensions/quick-edit";
import {
  review,
  setReview,
  type ReviewSource,
  type ReviewHandlers,
} from "../extensions/review";
import { selectionTooltip } from "../extensions/selection-tooltip";
import { suggestion } from "../extensions/suggestion";
import { themeExtensions } from "../extensions/theme";
import { getPendingContent } from "../lib/autosave";
import { getPeerViews, registerEditorView } from "../lib/editor-bridge";
import { editorCommands } from "../lib/editor-commands";
import {
  useEditorPreferences,
  type EditorPreferences,
} from "../store/use-editor-preferences";
import { useEditorStore, type GroupIndex } from "../store/use-editor-store";

interface CodeEditorProps {
  group: GroupIndex;
  fileId: Id<"files">;
  fileName: string;
  /** Latest content from the server; applied when the user has no unsaved edits. */
  value: string;
  canSyncRemote: boolean;
  autocompleteEnabled: boolean;
  onChange: (value: string) => void;
  /** The agent run to review inline; null for none. */
  reviewSource?: ReviewSource | null;
  /** Persists inline review actions; read on each action. */
  reviewHandlers?: { current: ReviewHandlers | null };
}

const aiExtensions = (
  fileName: string,
  autocompleteEnabled: boolean,
  autocompleteDelay: number,
) => [
  quickEdit(fileName),
  selectionTooltip(fileName),
  autocompleteEnabled
    ? [suggestion(fileName, autocompleteDelay), nextEdit]
    : [],
];

const selectPreferences = ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  lineNumbers,
  autocompleteDelay,
}: EditorPreferences): EditorPreferences => ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  lineNumbers,
  autocompleteDelay,
});

const remoteEdit = [
  Transaction.remote.of(true),
  Transaction.addToHistory.of(false),
];

/** Mirrors a local edit into the other mounted views of the same file. */
const syncPeers = (fileId: Id<"files">, update: ViewUpdate) => {
  for (const peer of getPeerViews(fileId, update.view)) {
    const inStep = peer.state.doc.eq(update.startState.doc);
    peer.dispatch({
      changes: inStep
        ? update.changes
        : {
            from: 0,
            to: peer.state.doc.length,
            insert: update.state.doc,
          },
      annotations: remoteEdit,
    });
  }
};

/** The view whose cursor the status bar shows (the last one focused). */
let cursorOwner: EditorView | null = null;

/** CRLF for a file written with CRLF throughout, else LF. */
const lineBreakOf = (text: string) =>
  text.includes("\r\n") && !/(^|[^\r])\n/.test(text) ? "\r\n" : "\n";

export const CodeEditor = ({
  group,
  fileId,
  fileName,
  value,
  canSyncRemote,
  autocompleteEnabled,
  onChange,
  reviewSource = null,
  reviewHandlers,
}: CodeEditorProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const preferences = useEditorPreferences(useShallow(selectPreferences));
  const { autocompleteDelay } = preferences;
  const lineBreakRef = useRef("\n");
  const compartments = useRef({
    language: new Compartment(),
    ai: new Compartment(),
    preferences: new Compartment(),
  });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    const { setCursor } = useEditorStore.getState();
    const {
      language,
      ai,
      preferences: preferencesCompartment,
    } = compartments.current;

    const reportCursor = (view: EditorView, state: EditorState) => {
      if (cursorOwner && cursorOwner !== view && !view.hasFocus) return;
      cursorOwner = view;
      const { head, from, to } = state.selection.main;
      const line = state.doc.lineAt(head);
      setCursor({
        line: line.number,
        column: head - line.from + 1,
        selected: to - from,
      });
    };

    const doc = getPendingContent(fileId) ?? value;
    lineBreakRef.current = lineBreakOf(doc);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [
          themeExtensions(),
          preferencesCompartment.of(editorPreferences(preferences)),
          customSetup,
          language.of(getLoadedLanguage(getLanguage(fileName)) ?? []),
          ai.of(aiExtensions(fileName, autocompleteEnabled, autocompleteDelay)),
          review(reviewHandlers ?? { current: null }),
          EditorView.contentAttributes.of({
            "aria-label": `Editor: ${fileName}`,
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged || update.selectionSet || update.focusChanged)
              reportCursor(update.view, update.state);
            const isLocalEdit = update.transactions.some(
              (tr) => tr.docChanged && !tr.annotation(Transaction.remote),
            );
            if (!isLocalEdit) return;
            const { doc } = update.state;
            // Saved with the file's own line breaks (the editor uses LF).
            onChangeRef.current(
              doc.sliceString(0, doc.length, lineBreakRef.current),
            );
            syncPeers(fileId, update);
          }),
        ],
      }),
    });
    viewRef.current = view;
    reportCursor(view, view.state);
    const unregister = registerEditorView(group, fileId, view, editorCommands);

    return () => {
      unregister();
      view.destroy();
      viewRef.current = null;
      if (cursorOwner === view) {
        cursorOwner = null;
        setCursor(null);
      }
    };
    // The view is created once per mounted file (the parent keys by file id);
    // later prop changes are applied through compartments and remote sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let current = true;
    void loadLanguage(getLanguage(fileName)).then((extension) => {
      const view = viewRef.current;
      const { language } = compartments.current;
      if (!current || !view || language.get(view.state) === extension) return;
      view.dispatch({ effects: language.reconfigure(extension) });
    });
    return () => {
      current = false;
    };
  }, [fileName]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.ai.reconfigure(
        aiExtensions(fileName, autocompleteEnabled, autocompleteDelay),
      ),
    });
  }, [fileName, autocompleteEnabled, autocompleteDelay]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.preferences.reconfigure(
        editorPreferences(preferences),
      ),
    });
  }, [preferences]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setReview.of(reviewSource) });
  }, [reviewSource]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !canSyncRemote) return;
    const { doc } = view.state;
    lineBreakRef.current = lineBreakOf(value);
    if (doc.sliceString(0, doc.length, lineBreakRef.current) === value) return;
    view.dispatch({
      changes: { from: 0, to: doc.length, insert: value },
      selection: {
        anchor: Math.min(view.state.selection.main.anchor, value.length),
      },
      annotations: remoteEdit,
    });
  }, [value, canSyncRemote]);

  return <div ref={containerRef} className="size-full overflow-hidden" />;
};
