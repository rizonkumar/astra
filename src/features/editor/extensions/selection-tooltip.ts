import {
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  EditorView,
  showTooltip,
  type Tooltip,
  type TooltipView,
} from "@codemirror/view";

import { askAgent } from "../lib/agent-bridge";
import { h, kbd, modKey, svgIcon, TOOLBAR_BUTTON } from "./dom";
import { isQuickEditActive, openQuickEdit } from "./quick-edit";

const SPARKLE_ICON =
  "M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z";

const createSelectionTooltip =
  (fileName: string) =>
  (view: EditorView): TooltipView => {
    const editButton = h(
      "button",
      {
        type: "button",
        className: TOOLBAR_BUTTON,
        onmousedown: (event: MouseEvent) => event.preventDefault(),
        onclick: () => openQuickEdit(view, fileName),
      },
      svgIcon(SPARKLE_ICON, "size-3.5 text-ai"),
      "Edit with AI",
      kbd(`${modKey()}K`),
    );
    const askButton = h(
      "button",
      {
        type: "button",
        className: TOOLBAR_BUTTON,
        onmousedown: (event: MouseEvent) => event.preventDefault(),
        onclick: () => {
          const { from, to } = view.state.selection.main;
          askAgent({
            fileName,
            code: view.state.sliceDoc(from, to),
            fromLine: view.state.doc.lineAt(from).number,
            toLine: view.state.doc.lineAt(to).number,
          });
        },
      },
      "Ask agent",
    );
    const dom = h(
      "div",
      {
        className: "flex items-center gap-0.5 p-1",
        role: "toolbar",
        ariaLabel: "Selection actions",
      },
      editButton,
      askButton,
    );
    return { dom, positioned: () => keepInScroller(view, dom) };
  };

/** CodeMirror's "off screen" top for a tooltip whose anchor isn't visible. */
const HIDDEN_TOP = "-10000px";
const GAP = 4;

/**
 * CodeMirror fits tooltips to the window, so near the bottom of the editor
 * the bar would hang over the terminal. Keep it inside the scroller: below
 * the selection when there's room, else above where the selection starts,
 * else pinned to the scroller's edge. Layout can't be read while CodeMirror
 * is placing tooltips, so this runs as its own measure.
 */
const keepInScroller = (view: EditorView, dom: HTMLElement) =>
  view.requestMeasure({
    key: dom,
    read: () => {
      if (dom.style.top === HIDDEN_TOP) return null;
      const box = view.scrollDOM.getBoundingClientRect();
      const rect = dom.getBoundingClientRect();
      const { from, to } = view.state.selection.main;
      const end = view.coordsAtPos(to, -1);
      if (!end) return null;
      const start = view.coordsAtPos(from, 1) ?? end;

      let top = end.bottom;
      if (top + rect.height > box.bottom) {
        const above = start.top - GAP - rect.height;
        top = above >= box.top ? above : box.bottom - rect.height - GAP;
      }
      top = Math.max(box.top + GAP, top);
      const right = box.left + view.scrollDOM.clientWidth - GAP;
      const left = Math.max(
        box.left + GAP,
        Math.min(rect.left, right - rect.width),
      );
      return { dy: top - rect.top, dx: left - rect.left };
    },
    // Move by the difference, so this works with fixed or absolute tooltips.
    write: (shift) => {
      if (!shift) return;
      if (shift.dy) {
        dom.style.top = `${parseFloat(dom.style.top) + shift.dy}px`;
      }
      if (shift.dx) {
        dom.style.left = `${parseFloat(dom.style.left) + shift.dx}px`;
      }
    },
  });

/** Floating actions under a non-empty selection: quick edit and ask agent. */
export const selectionTooltip = (fileName: string): Extension => {
  const create = createSelectionTooltip(fileName);

  const tooltipFor = (state: EditorState): Tooltip | null => {
    const { from, to, empty } = state.selection.main;
    if (empty || state.readOnly || isQuickEditActive(state)) return null;
    if (state.doc.sliceString(from, to).trim().length === 0) return null;
    return { pos: to, above: false, strictSide: false, create };
  };

  return StateField.define<Tooltip | null>({
    create: tooltipFor,
    update: (tooltip, tr) =>
      tr.docChanged || tr.selection || tr.effects.length > 0
        ? tooltipFor(tr.state)
        : tooltip,
    provide: (field) => showTooltip.from(field),
  });
};
