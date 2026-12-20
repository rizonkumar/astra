import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";

import { describeLoadError } from "./load-error";

describe("describeLoadError", () => {
  it("shows a ConvexError's own words", () => {
    expect(describeLoadError(new ConvexError("Project not found"), true)).toBe(
      "Project not found",
    );
    expect(
      describeLoadError(new ConvexError({ message: "Not allowed" }), true),
    ).toBe("Not allowed");
  });

  it("hides server internals behind a plain line", () => {
    const message = describeLoadError(
      new Error("[CONVEX Q(files:getFile)] Server Error"),
      true,
    );
    expect(message).not.toMatch(/CONVEX|Server Error/);
    expect(message).toMatch(/Retry/);
  });

  it("says offline first when the browser is offline", () => {
    expect(
      describeLoadError(new ConvexError("Project not found"), false),
    ).toMatch(/offline/);
  });
});
