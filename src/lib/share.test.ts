import { describe, expect, it } from "vitest";

import { share } from "./share";

const file = (id: string, added: number) => ({
  _id: id,
  path: `${id}.ts`,
  hunks: { pending: added },
});

describe("share", () => {
  it("returns what it had when everything reads the same", () => {
    const before = { a: [file("1", 1)], b: [] };
    expect(share(before, { a: [file("1", 1)], b: [] })).toBe(before);
  });

  it("changes only the way down to what changed", () => {
    const before = {
      a: [file("1", 1), file("2", 1)],
      b: [file("3", 1)],
    };
    const after = share(before, {
      a: [file("1", 1), file("2", 5)],
      b: [file("3", 1)],
    });
    expect(after).toEqual({
      a: [file("1", 1), file("2", 5)],
      b: [file("3", 1)],
    });
    expect(after.b).toBe(before.b);
    expect(after.a).not.toBe(before.a);
    expect(after.a[0]).toBe(before.a[0]);
    expect(after.a[1]).not.toBe(before.a[1]);
  });

  it("follows rows by id when one is added, removed or moved", () => {
    const before = [file("b", 1), file("c", 1)];
    const added = share(before, [file("a", 1), file("b", 1), file("c", 1)]);
    expect(added.map(({ _id }) => _id)).toEqual(["a", "b", "c"]);
    expect(added[1]).toBe(before[0]);
    expect(added[2]).toBe(before[1]);
    expect(share(before, [file("c", 1)])).toEqual([before[1]]);
    const moved = share(before, [file("c", 1), file("b", 1)]);
    expect(moved).toEqual([before[1], before[0]]);
  });

  it("tells a missing key from an undefined one, and null from an object", () => {
    type Row = { a?: number; b?: number };
    const next: Row = { b: undefined };
    expect(share<Row>({ a: undefined }, next)).toStrictEqual(next);
    expect(share<object | null>({ a: 1 }, null)).toBeNull();
    expect(share<object | undefined>(undefined, next)).toBe(next);
  });

  it("never changes what it is given", () => {
    const before = Object.freeze([Object.freeze(file("a", 1))]);
    const next = Object.freeze([Object.freeze(file("a", 2))]);
    expect(share(before, next)).toEqual([file("a", 2)]);
  });
});
