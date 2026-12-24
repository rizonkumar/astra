import { describe, expect, it } from "vitest";

import { similarThreadDetails, type ListedThread } from "./similar-threads";

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const at = (hour: number, minute = 0) =>
  new Date(2026, 11, 24, hour, minute).getTime();

const thread = (
  _id: string,
  fields: Partial<ListedThread> = {},
): ListedThread => ({
  _id,
  projectId: "p1",
  title: "Fix login",
  createdAt: at(9),
  ...fields,
});

const details = (...threads: ListedThread[]) =>
  Object.fromEntries(similarThreadDetails(threads, NOW));

describe("similarThreadDetails", () => {
  it("adds nothing to titles that are used once, or once per project", () => {
    expect(
      details(
        thread("a", { latestPrompt: "one" }),
        thread("b", { title: "Add search", latestPrompt: "two" }),
        thread("c", { projectId: "p2", latestPrompt: "three" }),
      ),
    ).toEqual({});
  });

  it("counts a thread listed twice once", () => {
    expect(details(thread("a"), thread("a"))).toEqual({});
  });

  it("ignores case and spacing in titles", () => {
    expect(
      details(
        thread("a", { latestPrompt: "one" }),
        thread("b", { title: " fix  Login ", latestPrompt: "two" }),
      ),
    ).toEqual({ a: "one", b: "two" });
  });

  it("names the models of two tries at one task", () => {
    expect(
      details(
        thread("a", { modelRef: "openai:gpt-5.5", branch: "fix-login" }),
        thread("b", { modelRef: "openai:gpt-5.4", branch: "fix-login-2" }),
      ),
    ).toEqual({ a: "GPT-5.5", b: "GPT-5.4" });
  });

  it("shows the branch where it differs, and the prompt elsewhere", () => {
    expect(
      details(
        thread("a", { branch: "fix-login", latestPrompt: "one" }),
        thread("b", { branch: "fix-login-2", latestPrompt: "one" }),
        thread("c", { latestPrompt: "Use a cookie" }),
      ),
    ).toEqual({ a: "fix-login", b: "fix-login-2", c: "Use a cookie" });
  });

  it("uses the prompt when both are on one branch", () => {
    expect(
      details(
        thread("a", { branch: "same", latestPrompt: "Use a cookie" }),
        thread("b", { branch: "same", latestPrompt: "Use a token" }),
      ),
    ).toEqual({ a: "Use a cookie", b: "Use a token" });
  });

  it("starts where long prompts part", () => {
    const start = "Please fix the login page so that it";
    expect(
      details(
        thread("a", { latestPrompt: `${start} works on a phone` }),
        thread("b", { latestPrompt: `${start} remembers me` }),
      ),
    ).toEqual({ a: "…works on a phone", b: "…remembers me" });
  });

  it("falls back to the start time when prompts are the same or say the title", () => {
    const made = details(
      thread("a", { latestPrompt: "Fix login", createdAt: at(9) }),
      thread("b", { latestPrompt: "Fix login", createdAt: at(10, 30) }),
    );
    expect(made.a).toMatch(/^started .*9:00/);
    expect(made.b).toMatch(/^started .*10:30/);
  });

  it("adds nothing when nothing differs", () => {
    expect(details(thread("a"), thread("b"))).toEqual({});
  });
});
