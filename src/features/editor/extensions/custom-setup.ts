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
import { linkedTags } from "./linked-tags";
import { expandedSelections } from "./selection-commands";
import { highlightUses } from "./symbol-uses";

const CHEVRON_PATH = { open: "m6 9 6 6 6-6", closed: "m9 18 6-6-6-6" };

const foldMarker = (open: boolean) =>
  h(
    "span",
    { className: "flex size-4 cursor-pointer items-center justify-center" },
    svgIcon(open ? CHEVRON_PATH.open : CHEVRON_PATH.closed, "size-3.5"),
  );

/**
 * Keys the workbench runs from its own list, where they can be changed in
 * Settings; here the old key would keep working after such a change.
 */
const WORKBENCH_KEYS = new Set([
  "Mod-Shift-l",
  "Mod-Alt-ArrowUp",
  "Mod-Alt-ArrowDown",
  "Shift-Alt-ArrowDown",
  "Mod-i",
]);

/** Base editing behaviour; user-adjustable parts live in `editorPreferences`. */
export const customSetup: Extension = [
  highlightSpecialChars(),
  history(),
  foldGutter({ markerDOM: foldMarker }),
  drawSelection(),
  dropCursor(),
  expandedSelections,
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  bracketMatching(),
  closeBrackets(),
  linkedTags,
  autocompletion(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  highlightUses,
  findWidget,
  indentationMarkers({
    colors: {
      light: "color-mix(in oklab, var(--border) 70%, transparent)",
      dark: "color-mix(in oklab, var(--border) 70%, transparent)",
      activeLight: "var(--muted-foreground)",
      activeDark: "var(--muted-foreground)",
    },
  }),
  keymap.of(
    [
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
    ].filter(({ key }) => !key || !WORKBENCH_KEYS.has(key)),
  ),
];
