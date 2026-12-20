import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
} from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from "@codemirror/view";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";

import { h, svgIcon } from "./dom";
import { findWidget } from "./find-panel";

const CHEVRON_PATH = { open: "m6 9 6 6 6-6", closed: "m9 18 6-6-6-6" };

const foldMarker = (open: boolean) =>
  h(
    "span",
    { className: "flex size-4 cursor-pointer items-center justify-center" },
    svgIcon(open ? CHEVRON_PATH.open : CHEVRON_PATH.closed, "size-3.5"),
  );

/** Base editing behaviour; user-adjustable parts live in `editorPreferences`. */
export const customSetup: Extension = [
  highlightSpecialChars(),
  history(),
  foldGutter({ markerDOM: foldMarker }),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  bracketMatching(),
  closeBrackets(),
  autocompletion(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  findWidget,
  indentationMarkers({
    colors: {
      light: "color-mix(in oklab, var(--border) 70%, transparent)",
      dark: "color-mix(in oklab, var(--border) 70%, transparent)",
      activeLight: "var(--muted-foreground)",
      activeDark: "var(--muted-foreground)",
    },
  }),
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...foldKeymap,
    ...completionKeymap,
    indentWithTab,
  ]),
];
