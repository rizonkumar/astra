import { describe, expect, it } from "vitest";

import { heldBack, leftQueue, unsavedText } from "./queue-state";

const item = (_id: string, failed = false) => ({ _id, failed });
const edit = { id: "a", original: "old", value: "new", saving: false };

describe("queue state", () => {
  it("holds back everything after a failed message", () => {
    const waiting = heldBack(
      [item("a"), item("b", true), item("c"), item("d", true), item("e")],
      null,
    );
    expect([...waiting]).toEqual([
      ["c", "failed"],
      ["e", "failed"],
    ]);
  });

  it("holds back what follows the message being edited", () => {
    expect([...heldBack([item("a"), item("b"), item("c")], "b")]).toEqual([
      ["c", "edit"],
    ]);
  });

  it("notices the edited message leaving, except while saving", () => {
    expect(leftQueue(edit, [item("a")])).toBe(false);
    expect(leftQueue(edit, [])).toBe(true);
    expect(leftQueue({ ...edit, saving: true }, [])).toBe(false);
  });

  it("keeps only text that was changed", () => {
    expect(unsavedText(edit)).toBe("new");
    expect(unsavedText({ ...edit, value: " old " })).toBeNull();
    expect(unsavedText({ ...edit, value: "  " })).toBeNull();
  });
});
