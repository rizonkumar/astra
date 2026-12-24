import { describe, expect, it } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { MessageAttachment } from "../types";
import { EMPTY_DRAFT } from "./drafts";
import {
  canSendEdit,
  describeEdit,
  fileIds,
  isEdited,
  promptDraft,
  withItsFrame,
} from "./prompt-edit";

const file = (id: string, nodeId?: string): MessageAttachment => ({
  storageId: id as Id<"_storage">,
  mimeType: "image/png",
  name: `${id}.png`,
  size: 1,
  ...(nodeId && { figma: { fileKey: "f", nodeId, name: "Frame" } }),
});

const prompt = {
  content: "Add a menu",
  context: { paths: ["a.ts"], snippets: [] },
  attachments: [file("one"), file("two", "1:2"), file("three", "1:2")],
};

describe("editing a prompt", () => {
  it("starts as it was sent, and knows when something changed", () => {
    const draft = promptDraft(prompt);
    const kept = fileIds(prompt);
    expect(draft).toMatchObject({ text: "Add a menu", paths: ["a.ts"] });
    expect(isEdited(prompt, draft, kept)).toBe(false);
    expect(isEdited(prompt, { ...draft, text: "Add" }, kept)).toBe(true);
    expect(isEdited(prompt, { ...draft, paths: [] }, kept)).toBe(true);
    expect(isEdited(prompt, draft, kept.slice(1))).toBe(true);
  });

  it("removes a Figma frame's picture and outline together", () => {
    const ids = (id: string) =>
      withItsFrame(prompt.attachments, id as Id<"_storage">);
    expect(ids("one")).toEqual(["one"]);
    expect(ids("two")).toEqual(["two", "three"]);
  });

  it("needs text or a file; context alone is nothing to send", () => {
    expect(canSendEdit({ ...EMPTY_DRAFT, text: "  " }, 0)).toBe(false);
    expect(canSendEdit({ ...EMPTY_DRAFT, paths: ["a.ts"] }, 0)).toBe(false);
    expect(canSendEdit(EMPTY_DRAFT, 1)).toBe(true);
    expect(canSendEdit({ ...EMPTY_DRAFT, text: "x" }, 0)).toBe(true);
  });

  it("says what sending does", () => {
    const plain = describeEdit({ onBranch: false, running: false, queued: 0 });
    expect(plain).toMatch(/new thread/);
    expect(plain).toMatch(/files as they are now/);
    expect(plain).not.toMatch(/queued|running/);
    const busy = describeEdit({ onBranch: true, running: true, queued: 2 });
    expect(busy).toMatch(/branch of its own/);
    expect(busy).toMatch(/goes on here/);
    expect(busy).toMatch(/queued messages stay/);
  });
});
