"use client";

import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightSpecialChars,
  lineNumbers,
} from "@codemirror/view";
import { useEffect, useRef } from "react";

import {
  getLanguage,
  getLoadedLanguage,
  loadLanguage,
} from "@/features/editor/extensions/languages";
import { themeExtensions } from "@/features/editor/extensions/theme";

interface ReadOnlyCodeProps {
  fileName: string;
  content: string;
}

/**
 * A lightweight, non-editable CodeMirror view with the editor's theme and
 * syntax highlighting. Text stays selectable and copyable.
 */
export const ReadOnlyCode = ({ fileName, content }: ReadOnlyCodeProps) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const language = getLanguage(fileName);
    // The language sits in a compartment so it can arrive later without
    // rebuilding the state (which would drop the scroll position and selection).
    const languageSlot = new Compartment();
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: content,
        extensions: [
          lineNumbers(),
          highlightSpecialChars(),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({
            "aria-label": `${fileName} (read-only)`,
            tabindex: "0",
          }),
          themeExtensions(),
          languageSlot.of(getLoadedLanguage(language) ?? []),
        ],
      }),
    });

    let cancelled = false;
    if (!getLoadedLanguage(language)) {
      loadLanguage(language)
        .then((extension) => {
          if (cancelled) return;
          view.dispatch({ effects: languageSlot.reconfigure(extension) });
        })
        // Without highlighting the code is still readable.
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
      view.destroy();
    };
  }, [fileName, content]);

  return <div ref={hostRef} className="h-full min-h-0 [&_.cm-editor]:h-full" />;
};
