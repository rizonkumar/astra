import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  showTooltip,
  ViewPlugin,
  WidgetType,
  type Tooltip,
  type TooltipView,
  type ViewUpdate,
} from "@codemirror/view";
import { toast } from "sonner";
import { z } from "zod";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
import { diffLines } from "@/lib/diff";

import { postAi, reportAiError } from "../../lib/ai-request";
import { blockUnder } from "../block-widget";
import { h, kbd, modKey, TOOLBAR_BUTTON } from "../dom";

type CreateTooltip = (view: EditorView) => TooltipView;

/** One proposed change, in current document positions. */
interface Hunk {
  id: number;
  /** Range the change replaces and its new text. */
  from: number;
  to: number;
  insert: string;
  /** Lines shown as removed (empty when the hunk only adds). */
  removed: { from: number; to: number } | null;
  /** Added lines, rendered as a block under (or above) `widgetPos`. */
  added: string[];
  widgetPos: number;
  widgetSide: -1 | 1;
}

type Phase =
  | { kind: "prompt"; from: number; to: number; create: CreateTooltip }
  | {
      kind: "loading";
      from: number;
      to: number;
      create: CreateTooltip;
      controller: AbortController;
    }
  | { kind: "review"; hunks: Hunk[]; create: CreateTooltip };

const responseSchema = z.object({ editedCode: z.string() });

const setPhase = StateEffect.define<Phase | null>();

class HunkWidget extends WidgetType {
  constructor(readonly hunk: Hunk) {
    super();
  }
  eq(other: HunkWidget) {
    return (
      other.hunk.id === this.hunk.id &&
      other.hunk.added.join("\n") === this.hunk.added.join("\n")
    );
  }
  toDOM(view: EditorView) {
    const { id, added } = this.hunk;
    const button = (label: string, onClick: () => void) =>
      h(
        "button",
        {
          type: "button",
          className: "cm-diff-hunk-button",
          onmousedown: (event: MouseEvent) => event.preventDefault(),
          onclick: onClick,
        },
        label,
      );
    return h(
      "div",
      { className: "cm-diff-hunk" },
      h(
        "div",
        {
          className: "cm-diff-hunk-actions",
          role: "group",
          ariaLabel: "Change",
        },
        button("Reject", () => resolveHunk(view, id, false)),
        button("Accept", () => resolveHunk(view, id, true)),
      ),
      ...added.map((line) =>
        h("div", { className: "cm-diff-added" }, line || "\u200b"),
      ),
    );
  }
  ignoreEvent() {
    return true;
  }
}

const reviewDecorations = (state: EditorState, hunks: Hunk[]) => {
  const ranges: Range<Decoration>[] = [];
  for (const hunk of hunks) {
    if (hunk.removed && hunk.removed.to > hunk.removed.from) {
      const first = state.doc.lineAt(hunk.removed.from).number;
      const last = state.doc.lineAt(hunk.removed.to).number;
      for (let line = first; line <= last; line++) {
        ranges.push(
          Decoration.line({ class: "cm-diff-removed" }).range(
            state.doc.line(line).from,
          ),
        );
      }
      ranges.push(
        Decoration.mark({ class: "cm-diff-removed-text" }).range(
          hunk.removed.from,
          hunk.removed.to,
        ),
      );
    }
    ranges.push(
      Decoration.widget({
        widget: new HunkWidget(hunk),
        block: true,
        side: hunk.widgetSide,
      }).range(hunk.widgetPos),
    );
  }
  return Decoration.set(ranges, true);
};

const quickEditField = StateField.define<Phase | null>({
  create: () => null,
  update(phase, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPhase)) return effect.value;
    }
    if (!phase) return phase;
    if (phase.kind === "prompt" && tr.isUserEvent("select")) return null;
    if (!tr.docChanged) return phase;
    // The plugin below aborts the request when this phase goes away.
    if (phase.kind === "loading") return null;
    // Any other edit invalidates the proposal's positions: drop it.
    if (phase.kind === "review") return null;
    return {
      ...phase,
      from: tr.changes.mapPos(phase.from, -1),
      to: tr.changes.mapPos(phase.to, 1),
    };
  },
  provide: (field) => [
    showTooltip.from(field, (phase): Tooltip | null => {
      if (!phase) return null;
      const pos =
        phase.kind === "review"
          ? Math.max(...phase.hunks.map((hunk) => hunk.widgetPos))
          : phase.to;
      return { pos, above: false, strictSide: false, create: phase.create };
    }),
    EditorView.decorations.compute([field], (state) => {
      const phase = state.field(field);
      if (!phase) return Decoration.none;
      if (phase.kind === "review") return reviewDecorations(state, phase.hunks);
      return phase.to > phase.from
        ? Decoration.set([
            Decoration.mark({ class: "cm-selectionMatch" }).range(
              phase.from,
              phase.to,
            ),
          ])
        : Decoration.none;
    }),
  ],
});

const loadingController = (state: EditorState) => {
  const phase = state.field(quickEditField, false);
  return phase?.kind === "loading" ? phase.controller : null;
};

/**
 * Aborts the in-flight request once its loading phase is replaced or dropped
 * (including doc edits), and when the view is destroyed, so a closed tab never
 * dispatches to a dead view or toasts for a closed file. Kept out of the
 * StateField so its reducer stays pure.
 */
const abortPlugin = ViewPlugin.fromClass(
  class {
    private controller: AbortController | null;
    constructor(view: EditorView) {
      this.controller = loadingController(view.state);
    }
    update(update: ViewUpdate) {
      const next = loadingController(update.state);
      if (this.controller && this.controller !== next) this.controller.abort();
      this.controller = next;
    }
    destroy() {
      this.controller?.abort();
    }
  },
);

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

const changesOf = (hunks: Hunk[]) =>
  hunks.map(({ from, to, insert }) => ({ from, to, insert }));

/** Accepts or rejects one hunk; the rest stay under review. */
const resolveHunk = (view: EditorView, id: number, accept: boolean) => {
  const phase = view.state.field(quickEditField);
  if (phase?.kind !== "review") return;
  const hunk = phase.hunks.find((candidate) => candidate.id === id);
  if (!hunk) return;
  const rest = phase.hunks.filter((candidate) => candidate !== hunk);
  const changes = view.state.changes(accept ? changesOf([hunk]) : []);
  const map = (pos: number, assoc: -1 | 1 = -1) => changes.mapPos(pos, assoc);
  const mapped = rest.map((other): Hunk => ({
    ...other,
    from: map(other.from),
    to: map(other.to, 1),
    removed: other.removed && {
      from: map(other.removed.from),
      to: map(other.removed.to, 1),
    },
    widgetPos: map(other.widgetPos, other.widgetSide),
  }));
  view.dispatch({
    changes,
    effects: setPhase.of(
      mapped.length > 0 ? { ...phase, hunks: mapped } : null,
    ),
    userEvent: accept ? "input.ai-edit" : undefined,
  });
  view.focus();
};

const accept = (view: EditorView) => {
  const phase = view.state.field(quickEditField);
  if (phase?.kind !== "review") return false;
  const changes = view.state.changes(changesOf(phase.hunks));
  const end = Math.max(...phase.hunks.map((hunk) => hunk.to));
  view.dispatch({
    changes,
    effects: setPhase.of(null),
    selection: { anchor: changes.mapPos(end, 1) },
    userEvent: "input.ai-edit",
  });
  view.focus();
  return true;
};

const reject = (view: EditorView) => {
  if (!view.state.field(quickEditField)) return false;
  close(view);
  return true;
};

const reviewTooltip =
  (count: number): CreateTooltip =>
  (view) => {
    const acceptButton = h(
      "button",
      {
        type: "button",
        className: `${TOOLBAR_BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`,
        onclick: () => accept(view),
      },
      count > 1 ? "Accept all" : "Accept",
      kbd(`${modKey()}↵`),
    );
    const rejectButton = h(
      "button",
      {
        type: "button",
        className: TOOLBAR_BUTTON,
        onclick: () => reject(view),
      },
      count > 1 ? "Reject all" : "Reject",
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
        count === 1 ? "AI edit" : `AI edit · ${count} changes`,
      ),
      h("span", { className: "flex-1" }),
      rejectButton,
      acceptButton,
    );
    return { dom, mount: () => acceptButton.focus() };
  };

/** A run of removed and added lines, `start` lines into the selected block. */
interface Change {
  start: number;
  removed: number;
  added: string[];
}

/** The hunk for a change: lines replaced, lines deleted, or lines inserted. */
const hunkFor = (
  doc: Text,
  firstLine: number,
  blockLines: number,
  id: number,
  { start, removed, added }: Change,
): Hunk => {
  const lineAt = (index: number) => doc.line(firstLine + index);
  const under = (line: { number: number; to: number }) => {
    const { pos, side } = blockUnder(doc, line);
    return { widgetPos: pos, widgetSide: side };
  };

  if (removed > 0) {
    const first = lineAt(start);
    const last = lineAt(start + removed - 1);
    const removedRange = { from: first.from, to: last.to };
    if (added.length > 0) {
      return {
        id,
        from: first.from,
        to: last.to,
        insert: added.join("\n"),
        removed: removedRange,
        added,
        ...under(last),
      };
    }
    const hasNext = last.number < doc.lines;
    return {
      id,
      from: hasNext ? first.from : Math.max(0, first.from - 1),
      to: hasNext ? doc.line(last.number + 1).from : last.to,
      insert: "",
      removed: removedRange,
      added: [],
      ...under(last),
    };
  }
  if (start < blockLines) {
    const line = lineAt(start);
    return {
      id,
      from: line.from,
      to: line.from,
      insert: `${added.join("\n")}\n`,
      removed: null,
      added,
      widgetPos: line.from,
      widgetSide: -1,
    };
  }
  const line = lineAt(start - 1);
  return {
    id,
    from: line.to,
    to: line.to,
    insert: `\n${added.join("\n")}`,
    removed: null,
    added,
    ...under(line),
  };
};

/**
 * Line hunks between the selected lines and their edited version, as changes
 * against the current document.
 */
const buildHunks = (
  state: EditorState,
  from: number,
  to: number,
  editedCode: string,
): Hunk[] => {
  const { doc } = state;
  const startLine = doc.lineAt(from);
  const endLine = doc.lineAt(to);
  const before = doc.sliceString(startLine.from, endLine.to).split("\n");
  const after = (
    doc.sliceString(startLine.from, from) +
    editedCode +
    doc.sliceString(to, endLine.to)
  ).split("\n");

  const hunks: Hunk[] = [];
  let oldIndex = 0;
  let pending: Change | null = null;
  const flush = () => {
    if (!pending) return;
    hunks.push(
      hunkFor(doc, startLine.number, before.length, hunks.length, pending),
    );
    pending = null;
  };

  for (const line of diffLines(before, after)) {
    if (line.type === "context") {
      flush();
      oldIndex++;
      continue;
    }
    pending ??= { start: oldIndex, removed: 0, added: [] };
    if (line.type === "del") {
      pending.removed++;
      oldIndex++;
    } else {
      pending.added.push(line.text);
    }
  }
  flush();
  return hunks;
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

    const hunks = buildHunks(view.state, current.from, current.to, editedCode);
    if (hunks.length === 0) {
      toast("The model suggested no changes.", { id: "quick-edit-empty" });
      close(view);
      return;
    }
    view.dispatch({
      effects: setPhase.of({
        kind: "review",
        hunks,
        create: reviewTooltip(hunks.length),
      }),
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
      if (event.key === "Escape" && !isComposingKey(event)) {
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

/** Quick edit's key: ⌘K by default, or the user's binding. */
const isQuickEditKey = (event: KeyboardEvent) =>
  matchesCommand(event, "editor.quickEdit");

/**
 * ⌘K on a selection → inline instruction → POST /api/quick-edit → the edit is
 * proposed as an inline diff (removed lines struck through, added lines in
 * tide). Each hunk can be accepted or rejected; ⌘↵ accepts the rest, Esc
 * rejects them. The document only changes on accept.
 */
export const quickEdit = (fileName: string): Extension => [
  quickEditField,
  abortPlugin,
  EditorView.domEventHandlers({
    keydown(event, view) {
      if (!isQuickEditKey(event) || view.state.selection.main.empty)
        return false;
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
