import {
  Prec,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
} from "@codemirror/view";
import { isHTTPError } from "ky";
import { z } from "zod";

import { isAbort, postAi, reportAiError } from "../../lib/ai-request";

const CONTEXT_LINES = 5;

const responseSchema = z.object({ suggestion: z.string() });

interface Suggestion {
  pos: number;
  text: string;
}

const setSuggestion = StateEffect.define<Suggestion | null>();

const suggestionField = StateField.define<Suggestion | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSuggestion)) return effect.value;
    }
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (suggestion) =>
      suggestion
        ? Decoration.set([
            Decoration.widget({
              widget: new GhostTextWidget(suggestion.text),
              side: 1,
            }).range(suggestion.pos),
          ])
        : Decoration.none,
    ),
});

class GhostTextWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: GhostTextWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-ghost-text";
    span.setAttribute("aria-hidden", "true");
    span.textContent = this.text;
    return span;
  }
}

const buildPayload = (view: EditorView, fileName: string) => {
  const { state } = view;
  const code = state.doc.toString();
  if (!code.trim()) return null;

  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const column = head - line.from;
  const first = Math.max(1, line.number - CONTEXT_LINES);
  const last = Math.min(state.doc.lines, line.number + CONTEXT_LINES);
  const linesBetween = (from: number, to: number) =>
    from > to
      ? ""
      : state.doc.sliceString(state.doc.line(from).from, state.doc.line(to).to);

  return {
    fileName,
    code,
    currentLine: line.text,
    previousLines: linesBetween(first, line.number - 1),
    textBeforeCursor: line.text.slice(0, column),
    textAfterCursor: line.text.slice(column),
    nextLines: linesBetween(line.number + 1, last),
    lineNumber: line.number,
  };
};

const requestPlugin = (fileName: string, delay: number) =>
  ViewPlugin.fromClass(
    class {
      private timer: number | undefined;
      private controller: AbortController | undefined;

      constructor(private readonly view: EditorView) {}

      update(update: ViewUpdate) {
        const typed = update.transactions.some(
          (tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"),
        );
        if (typed) {
          this.schedule();
        } else if (update.selectionSet || update.docChanged) {
          this.cancel();
        }
      }

      private schedule() {
        this.cancel();
        this.timer = window.setTimeout(() => void this.request(), delay);
      }

      private cancel() {
        window.clearTimeout(this.timer);
        this.controller?.abort();
        this.controller = undefined;
      }

      private async request() {
        const payload = buildPayload(this.view, fileName);
        if (!payload || !this.view.state.selection.main.empty) return;

        const controller = new AbortController();
        this.controller = controller;
        const pos = this.view.state.selection.main.head;

        try {
          const { suggestion } = await postAi(
            "/api/suggestion",
            payload,
            responseSchema,
            { signal: controller.signal, timeout: 10_000 },
          );
          if (controller.signal.aborted || !suggestion) return;
          if (this.view.state.selection.main.head !== pos) return;
          this.view.dispatch({
            effects: setSuggestion.of({ pos, text: suggestion }),
          });
        } catch (error) {
          if (isAbort(error)) return;
          if (isHTTPError(error) && error.response.status < 500) {
            reportAiError(error, "Autocomplete is unavailable right now.");
          }
        }
      }

      destroy() {
        this.cancel();
      }
    },
  );

const acceptSuggestion = (view: EditorView) => {
  const suggestion = view.state.field(suggestionField);
  if (!suggestion) return false;
  view.dispatch({
    changes: { from: suggestion.pos, insert: suggestion.text },
    selection: { anchor: suggestion.pos + suggestion.text.length },
    effects: setSuggestion.of(null),
    userEvent: "input.complete",
  });
  return true;
};

const dismissSuggestion = (view: EditorView) => {
  if (!view.state.field(suggestionField)) return false;
  view.dispatch({ effects: setSuggestion.of(null) });
  return true;
};

/**
 * Inline AI completions rendered as tide ghost text, requested `delay` ms after
 * typing stops; Tab accepts, Esc dismisses.
 */
export const suggestion = (fileName: string, delay: number): Extension => [
  suggestionField,
  requestPlugin(fileName, delay),
  Prec.highest(
    keymap.of([
      { key: "Tab", run: acceptSuggestion },
      { key: "Escape", run: dismissSuggestion },
    ]),
  ),
];
