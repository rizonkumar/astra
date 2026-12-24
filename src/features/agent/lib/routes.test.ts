import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { agentHref, editorHref, idFromUrl, projectHref } from "./routes";

describe("idFromUrl", () => {
  it("accepts a Convex-shaped id", () => {
    expect(idFromUrl("j57fvq4p3k0xyk2h1ptwn1cbjn6xqk2r")).toBe(
      "j57fvq4p3k0xyk2h1ptwn1cbjn6xqk2r",
    );
  });

  it("rejects anything else", () => {
    expect(idFromUrl(null)).toBeNull();
    expect(idFromUrl(undefined)).toBeNull();
    expect(idFromUrl("")).toBeNull();
    expect(idFromUrl("abc")).toBeNull();
    expect(idFromUrl("../../etc/passwd/aaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });
});

describe("hrefs", () => {
  const project = "j57fvq4p3k0xyk2h1ptwn1cbjn6xqk2r" as never;
  it("builds agent and editor links", () => {
    expect(agentHref()).toBe("/agent");
    expect(agentHref(project)).toBe(`/agent/${project}`);
    expect(editorHref(project)).toBe(`/projects/${project}`);
    expect(
      editorHref(project, { thread: "t" as never, message: "m" as never }),
    ).toBe(`/projects/${project}?thread=t&message=m`);
  });
});

describe("projectHref", () => {
  it("opens a thread in either layout", () => {
    const project = "p" as Id<"projects">;
    const thread = "t" as Id<"conversations">;
    expect(projectHref(project, "agent", { thread })).toBe("/agent/p?thread=t");
    expect(projectHref(project, "editor", { thread })).toBe(
      "/projects/p?thread=t",
    );
    expect(projectHref(project, "agent")).toBe("/agent/p");
  });
});
