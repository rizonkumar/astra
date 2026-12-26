"use client";

import { syntaxTree } from "@codemirror/language";
import {
  Annotation,
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { useConvex } from "convex/react";
import { useEffect, useReducer, useRef } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { bookmarkCompartment } from "@/features/bookmarks/extensions/bookmarks";
import { useEditorBookmarks } from "@/features/bookmarks/hooks/use-editor-bookmarks";
import { intelligence } from "@/features/intellisense/extensions/intelligence";
import { isCodeFile } from "@/features/intellisense/lib/code-files";
import { requestIntel } from "@/features/intellisense/store/use-intel-store";
import { colorSwatches } from "@/features/styles/extensions/colors";
import { styleCompletions, styles } from "@/features/styles/extensions/styles";
import { hasClasses } from "@/features/styles/lib/style-files";
import { requestStyles } from "@/features/styles/store/use-styles-store";
import {
  askForTests,
  canWriteTestsFor,
} from "@/features/test-runner/lib/write-tests";
import {
  convertLineEndings,
  detectLineEnding,
  restoreLineEndings,
} from "@/lib/line-endings";
import { mergeTexts, textChanges } from "@/lib/merge";

import type { Id } from "../../../../convex/_generated/dataModel";
import { blameCompartment } from "../extensions/blame";
import { coverageCompartment } from "../extensions/coverage";
import { customSetup } from "../extensions/custom-setup";
import { emmetAbbreviations } from "../extensions/emmet";
import {
  getLanguage,
  getLoadedLanguage,
  loadLanguage,
} from "../extensions/languages";
import { editorPreferences } from "../extensions/preferences";
import { remoteCursors, remotePlaces } from "../extensions/remote-cursors";
import { nextEdit } from "../extensions/next-edit";
import { peek } from "../extensions/peek";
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
import { useBlame } from "../hooks/use-blame";
import { useCoverageMarks } from "../hooks/use-coverage-marks";
import { useLiveCursors } from "../hooks/use-live-cursors";
import {
  getPendingContent,
  getQueuedSave,
  isBeingSaved,
  onFileSaved,
} from "../lib/autosave";
import {
  getActiveEditorView,
  getPeerViews,
  getViewOfFile,
  registerEditorView,
  reportEditorUpdate,
  takeCarriedText,
} from "../lib/editor-bridge";
import { editorCommands } from "../lib/editor-commands";
import { TIDY, tidyChanges } from "../lib/tidy";
import { registerTidy, tidyBeforeSave } from "../lib/tidy-on-save";
import {
  useEditorPreferences,
  type EditorPreferences,
} from "../store/use-editor-preferences";
import {
  useEditorStore,
  type GroupIndex,
  type SaveState,
} from "../store/use-editor-store";
import {
  getFileStyle,
  indentOf,
  tidyRulesOf,
  useFileStyle,
} from "../store/use-file-style";
import {
  convertLineEndingsOf,
  registerLineEndingConverter,
  useLineEndings,
} from "../store/use-line-endings";
import { moveRecordedPlaces, recordPlace } from "../store/use-place-history";
import { EditorContextMenu } from "./editor-context-menu";

interface CodeEditorProps {
  projectId: Id<"projects">;
  /** The branch whose copy of the file this is; null for main's. */
  branchId: Id<"branches"> | null;
  group: GroupIndex;
  fileId: Id<"files">;
  fileName: string;
  /** Latest content from the server; unsaved edits are merged into it. */
  value: string;
  saveState: SaveState | undefined;
  /** Someone who may only look: no edits, and none of the tools that make them. */
  readOnly?: boolean;
  autocompleteEnabled: boolean;
  /** `base` is the server's text the edit was made to. */
  onChange: (value: string, base: string) => void;
  /** Errors, completions and types; only where the project's own files show. */
  intelligence?: boolean;
  /**
   * The project, when this is its own file and not a branch's: only then are
   * there other people's cursors and a history of who changed what.
   */
  mainProjectId?: Id<"projects"> | null;
  /** The agent run to review inline; null for none. */
  reviewSource?: ReviewSource | null;
  /** The review is closed on the server: only pending hunks show again. */
  reviewClosed?: boolean;
  /** Persists inline review actions; read on each action. */
  reviewHandlers?: { current: ReviewHandlers | null };
}

/** The language services' features for a file they know. */
const intelExtensions = (
  fileId: Id<"files">,
  fileName: string,
  enabled: boolean,
) =>
  enabled
    ? [
        isCodeFile(fileName)
          ? intelligence(fileId, {
              typescript: /tsx?$/i.test(fileName),
              sources: [styleCompletions(fileId)],
            })
          : [],
        hasClasses(fileName) ? styles(fileId, fileName) : [],
      ]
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

/** All but `blame` and `coverage`, which aren't part of the editor's setup. */
const selectPreferences = ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  minimapSlider,
  minimapRender,
  minimapSize,
  lineNumbers,
  stickyScroll,
  codeIntelligence,
  formatOnSave,
  emmet,
  trimTrailingWhitespace,
  insertFinalNewline,
  vimMode,
  autocompleteDelay,
  aiFeatures,
}: EditorPreferences): Omit<EditorPreferences, "blame" | "coverage"> => ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  minimapSlider,
  minimapRender,
  minimapSize,
  lineNumbers,
  stickyScroll,
  codeIntelligence,
  formatOnSave,
  emmet,
  trimTrailingWhitespace,
  insertFinalNewline,
  vimMode,
  autocompleteDelay,
  aiFeatures,
});

const remoteEdit = [
  Transaction.remote.of(true),
  Transaction.addToHistory.of(false),
];

/** What a mirrored edit left the file at, with its own line endings. */
const mirrored = Annotation.define<{ raw: string; base: string }>();

/** Mirrors a local edit into the other mounted views of the same file. */
const syncPeers = (
  fileId: Id<"files">,
  update: ViewUpdate,
  text: { raw: string; base: string },
) => {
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
      annotations: [...remoteEdit, mirrored.of(text)],
    });
  }
};

/**
 * Applies the file's whitespace rules and line endings to an editor. By the
 * autosave, lines somebody's cursor is on stay as they are, and there is no
 * step to undo; `byHand`, it is an edit like any other.
 */
const tidyEditor = (
  view: EditorView,
  fileId: Id<"files">,
  fileName: string,
  byHand: boolean,
) => {
  if (view.state.readOnly || view.composing) return;
  // Not by the preferences while the project's own rules are on their way.
  const style = getFileStyle(fileId);
  if (!style) return;
  const cursors = byHand
    ? []
    : [view, ...getPeerViews(fileId, view)].flatMap(({ state }) => [
        ...state.selection.ranges.flatMap(({ from, to }) => [from, to]),
        ...remotePlaces(state),
      ]);
  const { length } = view.state.doc;
  const changes = tidyChanges(
    view.state,
    tidyRulesOf(style, useEditorPreferences.getState(), fileName),
    cursors.filter((at) => at <= length),
  );
  if (changes) {
    view.dispatch({
      changes,
      userEvent: TIDY,
      annotations: byHand ? [] : Transaction.addToHistory.of(false),
    });
  }
  const { endOfLine } = style;
  const ending = useLineEndings.getState().endings[fileId];
  if (endOfLine && ending && ending !== endOfLine) {
    convertLineEndingsOf(fileId, endOfLine);
  }
};

/** The view whose cursor the status bar shows (the last one focused). */
let cursorOwner: EditorView | null = null;

export const CodeEditor = ({
  projectId,
  branchId,
  group,
  fileId,
  fileName,
  value,
  saveState,
  readOnly = false,
  autocompleteEnabled,
  onChange,
  intelligence: intelligenceAllowed = false,
  mainProjectId = null,
  reviewSource = null,
  reviewClosed = false,
  reviewHandlers,
}: CodeEditorProps) => {
  const convex = useConvex();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const preferences = useEditorPreferences(useShallow(selectPreferences));
  const { autocompleteDelay, vimMode } = preferences;
  const style = useFileStyle(fileId);
  const fileNameRef = useRef(fileName);
  const showBlame = useEditorPreferences((store) => store.blame);
  const aiFeatures = preferences.aiFeatures && !readOnly;
  const { codeIntelligence } = preferences;
  const intelEnabled = intelligenceAllowed && codeIntelligence;
  /** The file's text with its own line endings (the editor's is LF). */
  const rawRef = useRef("");
  /** The server's text the editor's own is based on. */
  const baseRef = useRef("");
  /** Bumped when a write went through, to look at the server's text again. */
  const [savedCount, countSaved] = useReducer((count: number) => count + 1, 0);
  /** The file before the agent run under review, if any. */
  const reviewBeforeRef = useRef<string | undefined>(undefined);
  const compartments = useRef({
    language: new Compartment(),
    ai: new Compartment(),
    intel: new Compartment(),
    preferences: new Compartment(),
    vim: new Compartment(),
    emmet: new Compartment(),
    colors: new Compartment(),
    readOnly: new Compartment(),
  });

  useEffect(() => {
    onChangeRef.current = onChange;
    fileNameRef.current = fileName;
  }, [onChange, fileName]);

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
      emmet: emmetCompartment,
      colors: colorsCompartment,
      readOnly: readOnlyCompartment,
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

    /** For "Go back"; only the editor in use, not a peer or a hidden one. */
    const reportPlace = (view: EditorView) => {
      if (getActiveEditorView() !== view) return;
      const { head } = view.state.selection.main;
      const line = view.state.doc.lineAt(head);
      recordPlace(projectId, {
        fileId,
        branchId,
        line: line.number,
        column: head - line.from,
      });
    };

    const carried = takeCarriedText(fileId);
    const doc =
      getPendingContent(fileId) ??
      (carried === undefined ? value : restoreLineEndings(value, carried));
    baseRef.current = getQueuedSave(fileId)?.base ?? value;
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
          readOnlyCompartment.of(EditorState.readOnly.of(readOnly)),
          themeExtensions(),
          // Left of the line numbers.
          blameCompartment.of([]),
          coverageCompartment.of([]),
          bookmarkCompartment.of([]),
          preferencesCompartment.of(
            editorPreferences(
              preferences,
              indentOf(style, preferences.tabSize),
            ),
          ),
          // Before the base keys: Tab indents when there is nothing to expand.
          emmetCompartment.of(
            preferences.emmet ? emmetAbbreviations(fileName) : [],
          ),
          customSetup,
          colorsCompartment.of(colorSwatches(fileName)),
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
          remoteCursors,
          peek,
          EditorView.contentAttributes.of({
            "aria-label": `Editor: ${fileName}`,
            // Focusable as it is; this says so to tools that look for it.
            tabindex: "0",
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged || update.selectionSet || update.focusChanged)
              reportCursor(update.view, update.state);
            // The syntax tree also changes as a long file is read on.
            if (
              update.docChanged ||
              syntaxTree(update.state) !== syntaxTree(update.startState)
            ) {
              reportEditorUpdate(update.view, "text");
            } else if (update.selectionSet) {
              reportEditorUpdate(update.view, "cursor");
            }
            if (
              update.docChanged &&
              update.state.doc.lines !== update.startState.doc.lines &&
              // Both sides of a split get each edit; it moves them once.
              getViewOfFile(fileId) === update.view
            ) {
              const { doc: before } = update.startState;
              const { doc: after } = update.state;
              moveRecordedPlaces(projectId, { fileId, branchId }, (line) => {
                const { from } = before.line(Math.min(line, before.lines));
                return after.lineAt(update.changes.mapPos(from, 1)).number;
              });
            }
            if (update.selectionSet) reportPlace(update.view);
            for (const tr of update.transactions) {
              const text = tr.annotation(mirrored);
              if (!text) continue;
              rawRef.current = text.raw;
              baseRef.current = text.base;
            }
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
            onChangeRef.current(rawRef.current, baseRef.current);
            syncPeers(fileId, update, {
              raw: rawRef.current,
              base: baseRef.current,
            });
          }),
        ],
      }),
    });
    viewRef.current = view;
    reportCursor(view, view.state);
    const unregister = registerEditorView(group, fileId, view, editorCommands);
    reportPlace(view);
    const stopListening = onFileSaved((saved, content) => {
      if (saved !== fileId) return;
      baseRef.current = content;
      countSaved();
    });
    const unregisterConverter = registerLineEndingConverter(
      fileId,
      (to, save) => {
        const raw = convertLineEndings(rawRef.current, to);
        if (raw === rawRef.current) return;
        setRaw(raw);
        if (save) onChangeRef.current(raw, baseRef.current);
      },
    );

    const unregisterTidy = registerTidy(view, {
      fileId,
      tidy: (content) => {
        // What waits to be saved can be another branch's text of the file.
        if (content !== null && content !== rawRef.current) return;
        tidyEditor(view, fileId, fileNameRef.current, content === null);
      },
    });

    return () => {
      // Closed before its autosave, which finds no editor to tidy in then.
      const unsaved = getQueuedSave(fileId)?.content;
      if (unsaved !== undefined) tidyBeforeSave(fileId, unsaved);
      unregisterTidy();
      unregister();
      unregisterConverter();
      stopListening();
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
    viewRef.current?.dispatch({
      effects: compartments.current.emmet.reconfigure(
        preferences.emmet ? emmetAbbreviations(fileName) : [],
      ),
    });
  }, [fileName, preferences.emmet]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.colors.reconfigure(colorSwatches(fileName)),
    });
  }, [fileName]);

  useEffect(() => {
    // Also for a branch's copy: definitions and references work there.
    if (codeIntelligence && isCodeFile(fileName)) requestIntel();
    if (intelEnabled && hasClasses(fileName)) requestStyles(fileName);
    viewRef.current?.dispatch({
      effects: compartments.current.intel.reconfigure(
        intelExtensions(fileId, fileName, intelEnabled),
      ),
    });
  }, [fileId, fileName, intelEnabled, codeIntelligence]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.preferences.reconfigure(
        editorPreferences(preferences, indentOf(style, preferences.tabSize)),
      ),
    });
  }, [preferences, style]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.current.readOnly.reconfigure(
        EditorState.readOnly.of(readOnly),
      ),
    });
  }, [readOnly]);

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

  useLiveCursors(viewRef, mainProjectId, fileId);
  useBlame(viewRef, showBlame ? mainProjectId : null, fileId, value);
  useCoverageMarks(viewRef, mainProjectId, fileId);
  useEditorBookmarks(viewRef, projectId, branchId, fileId);

  // Someone else (or the agent) changed the file. Without unsaved edits their
  // text shows; with some, their changes are merged in under the cursor.
  useEffect(() => {
    const view = viewRef.current;
    // While a write is on its way the server's text is about to change again.
    if (!view || isBeingSaved(fileId)) return;
    const queued = getQueuedSave(fileId);
    // A write that failed for good: the text here is the only copy.
    if (!queued && saveState === "error") return;
    if (queued && value === baseRef.current) return;

    const raw = queued
      ? mergeTexts(baseRef.current, rawRef.current, value)
      : value;
    baseRef.current = value;
    rawRef.current = raw;
    useLineEndings.getState().setEnding(fileId, detectLineEnding(raw));
    // CodeMirror stores \n only; the line endings alone change nothing in it.
    const changes = textChanges(
      view.state.doc.toString(),
      raw.replace(/\r\n/g, "\n"),
    );
    if (changes.length > 0) view.dispatch({ changes, annotations: remoteEdit });
    if (queued) onChangeRef.current(raw, value);
  }, [value, saveState, savedCount, fileId]);

  return (
    <EditorContextMenu
      viewRef={viewRef}
      onWriteTests={
        mainProjectId && canWriteTestsFor(fileName)
          ? () => void askForTests(convex, mainProjectId, fileId)
          : undefined
      }
    >
      <div ref={containerRef} className="size-full overflow-hidden" />
    </EditorContextMenu>
  );
};
