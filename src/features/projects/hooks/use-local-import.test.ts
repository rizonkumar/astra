import { ConvexError } from "convex/values";
import { expect, it } from "vitest";

import { describeError } from "./use-local-import";

it("adds what to do only to a reason that doesn't say it", () => {
  expect(describeError(new ConvexError("a.ts is too large"))).toBe(
    "a.ts is too large. Try again, or pick a smaller folder.",
  );
  const full =
    "You have 100 projects, the most an account can have. Delete one to make room.";
  expect(describeError(new ConvexError(full))).toBe(full);
});
