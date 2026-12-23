import { ConvexError } from "convex/values";
import { expect, it } from "vitest";

import { errorText } from "./error-text";

it("keeps messages for people and replaces the rest", () => {
  expect(errorText(new ConvexError("The branch is full."))).toBe(
    "The branch is full.",
  );
  expect(errorText(new Error("Slow down."))).toBe("Slow down.");
  expect(errorText(new TypeError("Failed to fetch"))).toMatch(/connection/);
  for (const raw of [
    new Error("[CONVEX M(files:rename)] [Request ID: 1] Server Error"),
    new TypeError("Cannot read properties of undefined"),
    new Error(""),
    "text",
  ]) {
    expect(errorText(raw, "Couldn't save.")).toBe("Couldn't save.");
  }
});
