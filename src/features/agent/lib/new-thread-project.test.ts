import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { projectForNewThread } from "./new-thread-project";

const id = (value: string) => value as Id<"projects">;
const projects = [
  { _id: id("shared"), role: "viewer" },
  { _id: id("first"), role: "owner" },
  { _id: id("second"), role: "editor" },
];

describe("projectForNewThread", () => {
  it("starts in the open project", () => {
    expect(projectForNewThread(projects, id("second"))).toBe("second");
    expect(projectForNewThread(undefined, id("second"))).toBe("second");
  });

  it("starts in the first editable one from a deleted project's page", () => {
    expect(projectForNewThread(projects, id("gone"))).toBe("first");
  });

  it("never starts in a project the user can only view", () => {
    expect(projectForNewThread(projects, id("shared"))).toBe("first");
    expect(projectForNewThread(projects.slice(0, 1), id("shared"))).toBe(
      undefined,
    );
  });
});
