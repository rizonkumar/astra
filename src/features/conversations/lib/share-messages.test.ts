import { describe, expect, it } from "vitest";

import { shareMessages } from "./share-messages";

const message = (id: string, content: string, extra = {}) => ({
  _id: id,
  content,
  toolActivity: [{ tool: "readFiles", summary: "Read a.ts" }],
  startedAt: undefined as number | undefined,
  ...extra,
});

describe("shareMessages", () => {
  it("keeps every message but the one that grew", () => {
    const before = [message("a", "Hi"), message("b", "Hel")];
    const after = shareMessages(before, [
      message("a", "Hi"),
      message("b", "Hello"),
    ]);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[1].content).toBe("Hello");
  });

  it("notices a change deep inside a message", () => {
    const before = [message("a", "Hi")];
    const next = message("a", "Hi", {
      toolActivity: [{ tool: "readFiles", summary: "Read b.ts" }],
    });
    expect(shareMessages(before, [next])[0]).toBe(next);
  });

  it("returns the same list when nothing changed", () => {
    const before = [message("a", "Hi")];
    expect(shareMessages(before, [message("a", "Hi")])).toBe(before);
    const empty: typeof before = [];
    expect(shareMessages(empty, [])).toBe(empty);
  });

  it("follows messages added, removed and loaded earlier", () => {
    const before = [message("b", "2"), message("c", "3")];
    const earlier = shareMessages(before, [
      message("a", "1"),
      message("b", "2"),
      message("c", "3"),
    ]);
    expect(earlier.map(({ _id }) => _id)).toEqual(["a", "b", "c"]);
    expect(earlier[2]).toBe(before[1]);
    expect(shareMessages(before, [message("b", "2")])).toEqual([before[0]]);
  });
});
