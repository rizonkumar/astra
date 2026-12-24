import { describe, expect, it } from "vitest";

import { pinnedFirst } from "./pinned-first";

const items = ["b", "a", "d", "c"].map((_id) => ({ _id }));
const ids = (list: { _id: string }[]) => list.map(({ _id }) => _id).join("");

describe("pinnedFirst", () => {
  it("sorts the pinned ones and the others alike", () => {
    const byName = (a: { _id: string }, b: { _id: string }) =>
      a._id.localeCompare(b._id);
    expect(ids(pinnedFirst(items, new Set(["d", "c"]), byName))).toBe("cdab");
    expect(ids(pinnedFirst(items, new Set<string>(), byName))).toBe("abcd");
  });

  it("keeps the order there is without a sort, and the list itself", () => {
    expect(ids(pinnedFirst(items, new Set(["c", "a"])))).toBe("acbd");
    expect(ids(items)).toBe("badc");
  });
});
