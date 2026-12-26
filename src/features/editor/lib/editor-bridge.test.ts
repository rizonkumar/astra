import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  goToReviewHunk,
  registerEditorView,
  revealInActiveEditor,
  setFocusedEditorGroup,
  showReviewSource,
  undoAllReviewHunks,
} from "./editor-bridge";
import type { EditorCommands } from "./editor-commands";

const mount = (group: 0 | 1) => {
  const view = { dispatch: vi.fn() } as unknown as EditorView;
  const commands = {
    gotoHunk: vi.fn(),
    undoAllHunks: vi.fn(() => []),
    setReview: vi.fn(),
    reveal: vi.fn(),
  };
  const unmount = registerEditorView(
    group,
    `file${group}` as Id<"files">,
    view,
    commands as unknown as EditorCommands,
  );
  return { view, commands, unmount };
};

it("goes to a place in the focused editor, whichever file it shows", () => {
  const { view, commands, unmount } = mount(0);
  setFocusedEditorGroup(0);
  revealInActiveEditor({ line: 3 });
  expect(commands.reveal).toHaveBeenCalledWith(view, { line: 3 });
  unmount();
  expect(() => revealInActiveEditor({ line: 3 })).not.toThrow();
});

describe("review commands", () => {
  it("reach the focused editor, or the group they name", () => {
    const left = mount(0);
    const right = mount(1);
    setFocusedEditorGroup(1);

    goToReviewHunk(1);
    expect(right.commands.gotoHunk).toHaveBeenCalledWith(right.view, 1);
    expect(right.view.dispatch).not.toHaveBeenCalled();

    goToReviewHunk(-1, { group: 0, fromTop: true });
    expect(left.view.dispatch).toHaveBeenCalledWith({
      selection: { anchor: 0 },
    });
    expect(left.commands.gotoHunk).toHaveBeenCalledWith(left.view, -1);

    showReviewSource(0, null);
    expect(left.commands.setReview).toHaveBeenCalledWith(left.view, null);
    expect(undoAllReviewHunks(1)).toEqual([]);

    left.unmount();
    right.unmount();
  });

  it("do nothing without an editor", () => {
    expect(() => goToReviewHunk(1)).not.toThrow();
    expect(() => showReviewSource(1, null)).not.toThrow();
    expect(undoAllReviewHunks(0)).toBeNull();
  });
});
