import type { EditorView } from "@codemirror/view";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  flushAllSaves,
  flushSave,
  hasPendingSaves,
  scheduleSave,
  type SaveFile,
} from "./autosave";
import { registerTidy } from "./tidy-on-save";

const ID = "f" as Id<"files">;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A server that answers each write when told to. */
const slowServer = () => {
  const writes: {
    content: string;
    base?: string;
    settle: (error?: Error) => void;
  }[] = [];
  const save: SaveFile = ({ content, base }) =>
    new Promise<void>((resolve, reject) => {
      writes.push({
        content,
        base,
        settle: (error) => (error ? reject(error) : resolve()),
      });
    });
  return { writes, save };
};

it("writes a file once at a time, each on top of the one before", async () => {
  const { writes, save } = slowServer();
  scheduleSave(ID, "one", save, "zero");
  const first = flushSave(ID, save);
  scheduleSave(ID, "two", save, "zero");
  const all = flushAllSaves(save);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(writes).toHaveLength(1);

  writes[0].settle();
  await first;
  await vi.advanceTimersByTimeAsync(0);
  expect(writes[1]).toMatchObject({ content: "two", base: "one" });
  writes[1].settle();
  await all;
  expect(writes).toHaveLength(2);
  expect(hasPendingSaves()).toBe(false);
});

it("keeps later text on the old base when the write before it fails", async () => {
  const { writes, save } = slowServer();
  scheduleSave(ID, "one", save, "zero");
  const first = flushSave(ID, save);
  scheduleSave(ID, "two", save, "zero");
  writes[0].settle(new ConvexError("no"));
  await expect(first).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(writes[1]).toMatchObject({ content: "two", base: "zero" });
  writes[1].settle();
  await vi.advanceTimersByTimeAsync(0);
  expect(hasPendingSaves()).toBe(false);
});

it("saves the text as its open editor tidied it, in one write", async () => {
  const { writes, save } = slowServer();
  const unregister = registerTidy({} as EditorView, {
    fileId: ID,
    tidy: (content) => {
      const tidied = content!.trimEnd();
      if (tidied !== content) scheduleSave(ID, tidied, save, "zero");
    },
  });
  scheduleSave(ID, "one  ", save, "zero");
  await vi.advanceTimersByTimeAsync(5_000);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ content: "one", base: "zero" });
  writes[0].settle();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(writes).toHaveLength(1);
  expect(hasPendingSaves()).toBe(false);
  unregister();
});
