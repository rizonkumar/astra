import { describe, expect, it } from "vitest";

import { reviewTarget } from "./review-target";

const file = (path: string, status = "pending") => ({
  _id: `id-${path}`,
  path,
  status,
});

describe("reviewTarget", () => {
  const files = [file("a.ts", "accepted"), file("b.ts"), file("c.ts")];

  it("opens the first file still to review", () => {
    const waiting = [{ path: "b.ts" }, { path: "c.ts" }];
    expect(reviewTarget(files, waiting)?.file.path).toBe("b.ts");
  });

  it("uses the sheet when a pending file can't open in the editor", () => {
    expect(reviewTarget(files, [{ path: "b.ts" }])).toBeNull();
  });

  it("opens the file asked for even if another can't", () => {
    const found = reviewTarget(files, [{ path: "c.ts" }], "id-c.ts");
    expect(found?.entry.path).toBe("c.ts");
  });

  it("uses the sheet for a decided, missing or unknown file", () => {
    const waiting = [{ path: "a.ts" }];
    expect(reviewTarget(files, waiting, "id-a.ts")).toBeNull();
    expect(reviewTarget(files, waiting, "id-b.ts")).toBeNull();
    expect(reviewTarget(files, waiting, "nope")).toBeNull();
    expect(reviewTarget([], waiting)).toBeNull();
  });
});
