"use client";

import {
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { intelligence } from "@/features/intellisense/extensions/intelligence";
import { isCodeFile } from "@/features/intellisense/lib/code-files";
import { requestIntel } from "@/features/intellisense/store/use-intel-store";
import {
  convertLineEndings,
  detectLineEnding,
  restoreLineEndings,
} from "@/lib/line-endings";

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
  isReviewClosed,
  review,
  setReview,
  setReviewClosed,
  type ReviewSource,
  type ReviewHandlers,
} from "../extensions/review";
import { selectionTooltip } from "../extensions/selection-tooltip";
import { suggestion } from "../extensions/suggestion";
import { themeExtensions } from "../extensions/theme";
import { loadVim } from "../extensions/vim";
import { getPendingContent } from "../lib/autosave";
import { getPeerViews, registerEditorView } from "../lib/editor-bridge";
import { editorCommands } from "../lib/editor-commands";
import {
  useEditorPreferences,
  type EditorPreferences,
} from "../store/use-editor-preferences";
import { useEditorStore, type GroupIndex } from "../store/use-editor-store";
import {
  registerLineEndingConverter,
  useLineEndings,
} from "../store/use-line-endings";
import { EditorContextMenu } from "./editor-context-menu";

interface CodeEditorProps {
  group: GroupIndex;
  fileId: Id<"files">;
  fileName: string;
  /** Latest content from the server; applied when the user has no unsaved edits. */
  value: string;
  canSyncRemote: boolean;
  autocompleteEnabled: boolean;
  onChange: (value: string) => void;
  /** Errors, completions and types; only where the project's own files show. */
  intelligence?: boolean;
  /** The agent run to review inline; null for none. */
  reviewSource?: ReviewSource | null;
  /** The review is closed on the server: only pending hunks show again. */
  reviewClosed?: boolean;
  /** Persists inline review actions; read on each action. */
  reviewHandlers?: { current: ReviewHandlers | null };
}

/** The language service's features for a TypeScript or JavaScript file. */
const intelExtensions = (
  fileId: Id<"files">,
  fileName: string,
  enabled: boolean,
) =>
  enabled && isCodeFile(fileName)
    ? intelligence(fileId, { typescript: /tsx?$/i.test(fileName) })
    : [];

/** Quick edit, the selection actions and autocomplete; none when AI is off. */
const aiExtensions = (
  fileName: string,
  aiFeatures: boolean,
  autocompleteEnabled: boolean,
  autocompleteDelay: number,
) =>
  aiFeatures
    ? [
        quickEdit(fileName),
        selectionTooltip(fileName),
        autocompleteEnabled
          ? [suggestion(fileName, autocompleteDelay), nextEdit]
          : [],
      ]
    : [];

const selectPreferences = ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  minimapSlider,
  minimapRender,
  minimapSize,
  lineNumbers,
  codeIntelligence,
  formatOnSave,
  vimMode,
  autocompleteDelay,
  aiFeatures,
}: EditorPreferences): EditorPreferences => ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  minimapSlider,
  minimapRender,
  minimapSize,
  lineNumbers,
  codeIntelligence,
  formatOnSave,
  vimMode,
  autocompleteDelay,
  aiFeatures,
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

export const CodeEditor = ({
  group,
  fileId,
  fileName,
  value,
  canSyncRemote,
  autocompleteEnabled,
  onChange,
  intelligence: intelligenceAllowed = false,
  reviewSource = null,
  reviewClosed = false,
  reviewHandlers,
}: CodeEditorProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const preferences = useEditorPreferences(useShallow(selectPreferences));
  const { autocompleteDelay, aiFeatures, vimMode } = preferences;
  const intelEnabled = intelligenceAllowed && preferences.codeIntelligence;
  /** The file's text with its own line endings (the editor's is LF). */
  const rawRef = useRef("");
  /** The file before the agent run under review, if any. */
  const reviewBeforeRef = useRef<string | undefined>(undefined);
  const compartments = useRef({
    language: new Compartment(),
    ai: new Compartment(),
    intel: new Compartment(),
    preferences: new Compartment(),
    vim: new Compartment(),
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
      intel,
      preferences: preferencesCompartment,
      vim,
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
    const { setEnding } = useLineEndings.getState();
    const setRaw = (raw: string) => {
      rawRef.current = raw;
      setEnding(fileId, detectLineEnding(raw));
    };
    setRaw(doc);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [
          // First, so Vim sees a key before the other keymaps do.
          vim.of([]),
          themeExtensions(),
          preferencesCompartment.of(editorPreferences(preferences)),
          customSetup,
          language.of(getLoadedLanguage(getLanguage(fileName)) ?? []),
          ai.of(
            aiExtensions(
              fileName,
              aiFeatures,
              autocompleteEnabled,
              autocompleteDelay,
            ),
          ),
          intel.of(intelExtensions(fileId, fileName, intelEnabled)),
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
            // Saved with each line's own ending (the editor's text is LF).
            setRaw(
              restoreLineEndings(
                rawRef.current,
                update.state.doc.toString(),
                reviewBeforeRef.current,
              ),
            );
            onChangeRef.current(rawRef.current);
            syncPeers(fileId, update);
          }),
        ],
      }),
    });
    viewRef.current = view;
    reportCursor(view, view.state);
    const unregister = registerEditorView(group, fileId, view, editorCommands);
    const unregisterConverter = registerLineEndingConverter(
      fileId,
      (to, save) => {
        const raw = convertLineEndings(rawRef.current, to);
        if (raw === rawRef.current) return;
        setRaw(raw);
        if (save) onChangeRef.current(raw);
      },
    );

    return () => {
      unregister();
      unregisterConverter();
      view.destroy();
      viewRef.current = null;
      if (cursorOwner === view) {
        cursorOwner = null;
        setCursor(null);
      }
    };
    // The view is created once per mounted file: the parent keys this component
    // by branch and file id, so `fileId` and `group` never change for a
    // mounted editor (a rename only retargets the language and AI compartments). `reviewHandlers` is a stable ref object (its
    // `.current` is read on each action), so it is safe to capture once. Other
    // prop changes are applied through the compartments and effects below.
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
        aiExtensions(
          fileName,
          aiFeatures,
          autocompleteEnabled,
          autocompleteDelay,
        ),
      ),
    });
  }, [fileName, aiFeatures, autocompleteEnabled, autocompleteDelay]);

  useEffect(() => {
    if (intelEnabled && isCodeFile(fileName)) requestIntel();
    viewRef.current?.dispatch({
      effects: compartments.current.intel.reconfigure(
        intelExtensions(fileId, fileName, intelEnabled),
      ),
    });
  }, [fileId, fileName, intelEnabled]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.preferences.reconfigure(
        editorPreferences(preferences),
      ),
    });
  }, [preferences]);

  useEffect(() => {
    const { vim } = compartments.current;
    const apply = (extension: Extension) =>
      viewRef.current?.dispatch({ effects: vim.reconfigure(extension) });
    if (!vimMode) return apply([]);
    let current = true;
    loadVim().then(
      (extension) => {
        if (current) apply(extension);
      },
      () => toast.error("Couldn't load Vim mode", { id: "vim" }),
    );
    return () => {
      current = false;
    };
  }, [vimMode]);

  useEffect(() => {
    reviewBeforeRef.current = reviewSource?.before;
    viewRef.current?.dispatch({ effects: setReview.of(reviewSource) });
  }, [reviewSource]);

  // Also runs on mount, so a new view starts with the right state.
  useEffect(() => {
    const view = viewRef.current;
    if (view && isReviewClosed(view.state) !== reviewClosed) {
      view.dispatch({ effects: setReviewClosed.of(reviewClosed) });
    }
  }, [reviewClosed]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !canSyncRemote) return;
    const { doc } = view.state;
    rawRef.current = value;
    useLineEndings.getState().setEnding(fileId, detectLineEnding(value));
    // Only the line endings differ: nothing to change in the editor.
    // CodeMirror stores \n only, so clamp against the normalized length.
    const normalized = value.replace(/\r\n/g, "\n");
    if (doc.toString() === normalized) return;
    view.dispatch({
      changes: { from: 0, to: doc.length, insert: normalized },
      selection: {
        anchor: Math.min(view.state.selection.main.anchor, normalized.length),
      },
      annotations: remoteEdit,
    });
  }, [value, canSyncRemote, fileId]);

  return (
    <EditorContextMenu viewRef={viewRef}>
      <div ref={containerRef} className="size-full overflow-hidden" />
    </EditorContextMenu>
  );
};
