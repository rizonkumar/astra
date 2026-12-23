import { indentUnit } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";

import type { EditorPreferences } from "../store/use-editor-preferences";
import { miniMap } from "./minimap";

/** The user-adjustable part of the editor, swapped live through a compartment. */
export const editorPreferences = ({
  fontSize,
  tabSize,
  wordWrap,
  minimap,
  minimapRender,
  minimapSize,
  minimapSlider,
  lineNumbers: showLineNumbers,
}: Omit<EditorPreferences, "blame" | "coverage">): Extension => [
  showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
  EditorState.tabSize.of(tabSize),
  indentUnit.of(" ".repeat(tabSize)),
  EditorView.editorAttributes.of({ style: `font-size: ${fontSize}px` }),
  wordWrap ? EditorView.lineWrapping : [],
  minimap
    ? miniMap({
        render: minimapRender,
        size: minimapSize,
        slider: minimapSlider,
      })
    : [],
];
