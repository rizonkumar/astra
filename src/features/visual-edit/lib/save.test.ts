import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  flushSave,
  getPendingContent,
  scheduleSave,
  type SaveFile,
} from "@/features/editor/lib/autosave";

import type { Id } from "../../../../convex/_generated/dataModel";
import { writeChange, type FileHandle } from "./save";

const change = { path: "a.css", before: "a\nb\nc\n", after: "a\nB\nc\n" };

let count = 0;
const setUp = (overrides: Partial<FileHandle> = {}) => {
  const saves: { to: string; content: string; base?: string }[] = [];
  const saveTo =
    (to: string): SaveFile =>
    async ({ content, base }) => {
      saves.push({ to, content, base });
    };
  const handle: FileHandle = {
    key: `file${count++}` as Id<"files">,
    save: saveTo("main"),
    view: null,
    sameVersion: true,
    saved: () => change.before,
    ...overrides,
  };
  return { handle, saves, saveTo };
};

afterEach(() => void vi.restoreAllMocks());

describe("writing a visual change", () => {
  it("sends the text it was made to, so the server can merge", async () => {
    const { handle, saves } = setUp();
    await writeChange(change, handle);
    expect(saves).toEqual([
      { to: "main", content: change.after, base: change.before },
    ]);
  });

  it("keeps what others saved in the meantime", async () => {
    const { handle, saves } = setUp({ saved: () => "new\na\nb\nc\n" });
    await writeChange(change, handle);
    expect(saves[0].content).toBe("new\na\nB\nc\n");
  });

  it("refuses when the same place changed, or the file is gone", async () => {
    const other = setUp({ saved: () => "a\nX\nc\n" });
    await expect(writeChange(change, other.handle)).rejects.toThrow(/changed/);
    const gone = setUp({ saved: () => null });
    await expect(writeChange(change, gone.handle)).rejects.toThrow(/deleted/);
    expect([...other.saves, ...gone.saves]).toEqual([]);
  });

  it("goes on top of an unsaved tab, with that tab's base", async () => {
    const { handle, saves, saveTo } = setUp();
    scheduleSave(handle.key, "a\nb\nc\ntyped\n", saveTo("main"), "a\nb\nc\n");
    await writeChange(change, handle);
    expect(saves).toEqual([
      { to: "main", content: "a\nB\nc\ntyped\n", base: "a\nb\nc\n" },
    ]);
    expect(getPendingContent(handle.key)).toBeUndefined();
  });

  it("doesn't mix with an unsaved tab of another branch", async () => {
    const { handle, saves, saveTo } = setUp({ sameVersion: false });
    scheduleSave(handle.key, "on the branch", saveTo("branch"), "x");
    await writeChange(change, handle);
    expect(saves).toEqual([
      { to: "branch", content: "on the branch", base: "x" },
      { to: "main", content: change.after, base: change.before },
    ]);
  });

  it("changes the open editor, whose lines end with \\n", async () => {
    let state = EditorState.create({ doc: "a\nb\nc\ntyped" });
    const { handle, saves } = setUp();
    const view = {
      dom: { isConnected: true },
      get state() {
        return state;
      },
      dispatch: (spec: Parameters<EditorState["update"]>[0]) => {
        state = state.update(spec).state;
        scheduleSave(handle.key, state.doc.toString(), handle.save, "a\nb\nc");
      },
    } as unknown as EditorView;
    const crlf = {
      path: "a.css",
      before: "a\r\nb\r\nc\r\n",
      after: "a\r\nB\r\nc\r\n",
    };
    await writeChange(crlf, { ...handle, view });
    expect(state.doc.toString()).toBe("a\nB\nc\ntyped");
    expect(saves).toHaveLength(1);
  });

  it("only sends again what a failed save left behind", async () => {
    const { handle, saves } = setUp();
    scheduleSave(handle.key, change.after, handle.save, change.before);
    await writeChange(change, handle);
    expect(saves).toEqual([
      { to: "main", content: change.after, base: change.before },
    ]);
    await flushSave(handle.key, handle.save);
    expect(saves).toHaveLength(1);
  });
});
