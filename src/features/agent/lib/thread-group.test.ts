import { describe, expect, it } from "vitest";

import { groupActionsFor } from "./thread-group";

const thread = (state: "plain" | "pinned" | "archived") => ({
  pinned: state === "pinned",
  archived: state === "archived",
});

describe("groupActionsFor", () => {
  it("offers what changes some of them", () => {
    expect(groupActionsFor([thread("plain"), thread("pinned")])).toEqual({
      pin: "pin",
      archive: "archive",
    });
    expect(groupActionsFor([thread("pinned"), thread("pinned")])).toEqual({
      pin: "unpin",
      archive: "archive",
    });
  });

  it("doesn't pin archived ones", () => {
    expect(groupActionsFor([thread("archived"), thread("pinned")])).toEqual({
      pin: null,
      archive: "archive",
    });
    expect(groupActionsFor([thread("archived")])).toEqual({
      pin: null,
      archive: "restore",
    });
  });
});
