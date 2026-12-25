import { indentUnit } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";

import {
  bookmarkGutter,
  toggleOnClick,
} from "@/features/bookmarks/extensions/bookmarks";

import type { EditorPreferences } from "../store/use-editor-preferences";
import type { Indent } from "../store/use-file-style";
import { miniMap } from "./minimap";
import { stickyScroll } from "./sticky-scroll";

/** The user-adjustable part of the editor, swapped live through a compartment. */
export const editorPreferences = (
  {
    fontSize,
    wordWrap,
    minimap,
    minimapRender,
    minimapSize,
    minimapSlider,
    lineNumbers: showLineNumbers,
    stickyScroll: showStickyScroll,
  }: Omit<EditorPreferences, "blame" | "coverage" | "tabSize">,
  indent: Indent,
): Extension => [
  showLineNumbers
    ? [
        lineNumbers({ domEventHandlers: toggleOnClick }),
        highlightActiveLineGutter(),
      ]
    : bookmarkGutter,
  EditorState.tabSize.of(indent.tabWidth),
  indentUnit.of(indent.useTabs ? "\t" : " ".repeat(indent.size)),
  EditorView.editorAttributes.of({ style: `font-size: ${fontSize}px` }),
  wordWrap ? EditorView.lineWrapping : [],
  minimap
    ? miniMap({
        render: minimapRender,
        size: minimapSize,
        slider: minimapSlider,
      })
    : [],
  showStickyScroll ? stickyScroll : [],
];
