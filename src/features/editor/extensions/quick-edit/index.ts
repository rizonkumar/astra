import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
  type TooltipView,
} from "@codemirror/view";
import { z } from "zod";

import { postAi, reportAiError } from "../../lib/ai-request";
import { h, kbd, modKey, TOOLBAR_BUTTON } from "../dom";

type CreateTooltip = (view: EditorView) => TooltipView;

type Phase =
  | { kind: "prompt"; from: number; to: number; create: CreateTooltip }
  | {
      kind: "loading";
      from: number;
      to: number;
      create: CreateTooltip;
      controller: AbortController;
    }
  | {
      kind: "review";
      from: number;
      to: number;
      create: CreateTooltip;
      original: string;
    };

const responseSchema = z.object({ editedCode: z.string() });

const setPhase = StateEffect.define<Phase | null>();

const quickEditField = StateField.define<Phase | null>({
  create: () => null,
  update(phase, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPhase)) return effect.value;
    }
    if (!phase) return phase;
    if (phase.kind === "prompt" && tr.isUserEvent("select")) return null;
    if (phase.kind === "loading" && tr.docChanged) {
      phase.controller.abort();
      return null;
    }
    if (!tr.docChanged) return phase;
    return {
      ...phase,
      from: tr.changes.mapPos(phase.from, -1),
      to: tr.changes.mapPos(phase.to, 1),
    };
  },
  provide: (field) => [
    showTooltip.from(field, (phase): Tooltip | null =>
      phase
        ? {
            pos: phase.to,
            above: false,
            strictSide: false,
            create: phase.create,
          }
        : null,
    ),
    EditorView.decorations.from(field, (phase) =>
      phase && phase.to > phase.from
        ? Decoration.set([
            Decoration.mark({
              class:
                phase.kind === "review" ? "cm-ai-edit" : "cm-selectionMatch",
            }).range(phase.from, phase.to),
          ])
        : Decoration.none,
    ),
  ],
});

export const isQuickEditActive = (state: EditorState) =>
  state.field(quickEditField, false) != null;

const PANEL =
  "flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2 p-2 text-[13px]";

const close = (view: EditorView) => {
  const phase = view.state.field(quickEditField);
  if (phase?.kind === "loading") phase.controller.abort();
  view.dispatch({ effects: setPhase.of(null) });
  view.focus();
};

const accept = (view: EditorView) => {
  const phase = view.state.field(quickEditField);
  if (phase?.kind !== "review") return false;
  view.dispatch({
    effects: setPhase.of(null),
    selection: { anchor: phase.to },
  });
  view.focus();
  return true;
};

const reject = (view: EditorView) => {
  const phase = view.state.field(quickEditField);
  if (!phase) return false;
  if (phase.kind !== "review") {
    close(view);
    return true;
  }
  view.dispatch({
    changes: { from: phase.from, to: phase.to, insert: phase.original },
    selection: { anchor: phase.from, head: phase.from + phase.original.length },
    effects: setPhase.of(null),
    userEvent: "input.ai-reject",
  });
  view.focus();
  return true;
};

const reviewTooltip: CreateTooltip = (view) => {
  const acceptButton = h(
    "button",
    {
      type: "button",
      className: `${TOOLBAR_BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`,
      onclick: () => accept(view),
    },
    "Accept",
    kbd(`${modKey()}↵`),
  );
  const rejectButton = h(
    "button",
    { type: "button", className: TOOLBAR_BUTTON, onclick: () => reject(view) },
    "Reject",
    kbd("Esc"),
  );
  const dom = h(
    "div",
    {
      className: "flex items-center gap-2 p-1.5 text-[13px]",
      role: "group",
      ariaLabel: "Review AI edit",
    },
    h(
      "span",
      {
        className:
          "px-1 font-mono text-[11px] uppercase tracking-[0.08em] text-ai",
      },
      "AI edit",
    ),
    h("span", { className: "flex-1" }),
    rejectButton,
    acceptButton,
  );
  return { dom, mount: () => acceptButton.focus() };
};

const loadingTooltip =
  (instruction: string): CreateTooltip =>
  (view) => {
    const dom = h(
      "div",
      { className: `${PANEL} flex-row items-center`, role: "status" },
      h(
        "span",
        { className: "text-shimmer flex-1 truncate" },
        `Editing: ${instruction}`,
      ),
      h(
        "button",
        {
          type: "button",
          className: TOOLBAR_BUTTON,
          onclick: () => close(view),
        },
        "Cancel",
        kbd("Esc"),
      ),
    );
    return { dom };
  };

const run = async (view: EditorView, fileName: string, instruction: string) => {
  const phase = view.state.field(quickEditField);
  if (phase?.kind !== "prompt") return;

  const { from, to } = phase;
  const controller = new AbortController();
  view.dispatch({
    effects: setPhase.of({
      kind: "loading",
      from,
      to,
      controller,
      create: loadingTooltip(instruction),
    }),
  });

  try {
    const { editedCode } = await postAi(
      "/api/quick-edit",
      {
        selectedCode: view.state.sliceDoc(from, to),
        fullCode: view.state.doc.toString(),
        instruction,
        fileName,
      },
      responseSchema,
      { signal: controller.signal, timeout: 60_000 },
    );
    const current = view.state.field(quickEditField);
    if (current?.kind !== "loading" || current.controller !== controller)
      return;

    const original = view.state.sliceDoc(current.from, current.to);
    view.dispatch({
      changes: { from: current.from, to: current.to, insert: editedCode },
      effects: setPhase.of({
        kind: "review",
        from: current.from,
        to: current.from + editedCode.length,
        original,
        create: reviewTooltip,
      }),
      userEvent: "input.ai-edit",
    });
  } catch (error) {
    if (controller.signal.aborted) return;
    reportAiError(error, "Quick edit failed. Try again.");
    const current = view.state.field(quickEditField);
    if (current?.kind === "loading" && current.controller === controller) {
      view.dispatch({ effects: setPhase.of(null) });
    }
  }
};

const promptTooltip =
  (fileName: string): CreateTooltip =>
  (view) => {
    const input = h("input", {
      type: "text",
      placeholder: "Describe the change…",
      ariaLabel: "Quick edit instruction",
      autocomplete: "off",
      spellcheck: false,
      className:
        "h-8 w-full rounded-sm border border-input bg-muted px-2 font-sans text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary",
    });
    const form = h(
      "form",
      { className: PANEL },
      input,
      h(
        "div",
        { className: "flex items-center gap-2 text-xs text-muted-foreground" },
        h(
          "span",
          { className: "flex items-center gap-1" },
          kbd("↵"),
          "to edit",
        ),
        h(
          "span",
          { className: "flex items-center gap-1" },
          kbd("Esc"),
          "to cancel",
        ),
      ),
    );
    form.onsubmit = (event) => {
      event.preventDefault();
      const instruction = input.value.trim();
      if (instruction) void run(view, fileName, instruction);
    };
    input.onkeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(view);
      }
    };
    return { dom: form, mount: () => input.focus() };
  };

/** Opens the ⌘K prompt for the current selection. */
export const openQuickEdit = (view: EditorView, fileName: string) => {
  const { from, to, empty } = view.state.selection.main;
  if (empty || view.state.readOnly) return false;
  view.dispatch({
    effects: setPhase.of({
      kind: "prompt",
      from,
      to,
      create: promptTooltip(fileName),
    }),
  });
  return true;
};

const isModK = (event: KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === "k";

/**
 * ⌘K on a selection → inline instruction → POST /api/quick-edit → the edit is
 * applied with a tide highlight until accepted (⌘↵) or rejected (Esc).
 */
export const quickEdit = (fileName: string): Extension => [
  quickEditField,
  EditorView.domEventHandlers({
    keydown(event, view) {
      if (!isModK(event) || view.state.selection.main.empty) return false;
      event.preventDefault();
      event.stopPropagation();
      return openQuickEdit(view, fileName);
    },
  }),
  Prec.highest(
    keymap.of([
      { key: "Mod-Enter", run: accept },
      { key: "Escape", run: reject },
    ]),
  ),
];
