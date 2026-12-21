import { describe, expect, it } from "vitest";

import {
  editorPathForAgentPath,
  withoutAiWhenOff,
} from "@/features/editor/lib/ai-features";
import { DASHBOARD_HREF } from "@/lib/routes";

const items = [
  { id: "file.save" },
  { id: "agent.focus", ai: true },
  { id: "view.search", ai: false },
];

describe("withoutAiWhenOff", () => {
  it("keeps everything while AI features are on", () => {
    expect(withoutAiWhenOff(items, true).map(({ id }) => id)).toEqual([
      "file.save",
      "agent.focus",
      "view.search",
    ]);
  });

  it("drops the AI items while AI features are off", () => {
    expect(withoutAiWhenOff(items, false).map(({ id }) => id)).toEqual([
      "file.save",
      "view.search",
    ]);
  });

  it("returns a new array", () => {
    expect(withoutAiWhenOff(items, true)).not.toBe(items);
  });
});

describe("editorPathForAgentPath", () => {
  it("opens a project's agent view in the Editor", () => {
    expect(editorPathForAgentPath("/agent/abc123")).toBe("/projects/abc123");
    expect(editorPathForAgentPath("/agent/abc123/")).toBe("/projects/abc123");
  });

  it("sends the threads list and the board to the dashboard", () => {
    expect(editorPathForAgentPath("/agent")).toBe(DASHBOARD_HREF);
    expect(editorPathForAgentPath("/agent/")).toBe(DASHBOARD_HREF);
    expect(editorPathForAgentPath("/agent/board")).toBe(DASHBOARD_HREF);
  });

  it("ignores paths outside the Agent layout", () => {
    expect(editorPathForAgentPath("/projects/abc123")).toBeNull();
    expect(editorPathForAgentPath("/agentic")).toBeNull();
    expect(editorPathForAgentPath("/agent/abc/def")).toBeNull();
  });
});
