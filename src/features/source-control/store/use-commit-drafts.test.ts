import { beforeEach, describe, expect, it } from "vitest";

import { useCommitDrafts } from "./use-commit-drafts";

const state = () => useCommitDrafts.getState();

describe("commit drafts", () => {
  beforeEach(() => useCommitDrafts.setState({ drafts: {} }));

  it("keeps a message per project, and forgets an emptied one", () => {
    state().write("a", "Fix the header");
    state().write("b", "Add a cart", true);
    expect(state().drafts.a?.message).toBe("Fix the header");
    expect(state().drafts.b?.aiWritten).toBe(true);
    state().write("a", "");
    expect(Object.keys(state().drafts)).toEqual(["b"]);
  });

  it("gives the message back when the push fails", () => {
    state().write("a", "Fix the header");
    state().send("a");
    expect(state().drafts.a?.message).toBe("");
    state().settle("a", true);
    expect(state().drafts.a).toMatchObject({
      message: "Fix the header",
      sent: null,
    });
  });

  it("doesn't write over what was typed during the push", () => {
    state().write("a", "First");
    state().send("a");
    state().write("a", "Second");
    state().settle("a", true);
    expect(state().drafts.a?.message).toBe("Second");
  });

  it("forgets the message once it is pushed", () => {
    state().write("a", "Fix the header");
    state().send("a");
    state().settle("a", false);
    expect(state().drafts).toEqual({});
  });
});
