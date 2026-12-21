import { describe, expect, it } from "vitest";

import { agentHref, editorHref, idFromUrl } from "./routes";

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
  });
});
