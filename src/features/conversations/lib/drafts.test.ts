import { describe, expect, it } from "vitest";

import { ATTACHMENT_SEND_TTL_MS } from "../../../../convex/lib/attachments";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  draftKey,
  EMPTY_DRAFT,
  mergeDrafts,
  putDraft,
  quotaSafeStorage,
  sendableAttachments,
  type ThreadDraft,
} from "./drafts";

const draft = (text: string, updatedAt = 1): ThreadDraft => ({
  ...EMPTY_DRAFT,
  text,
  updatedAt,
});

describe("drafts", () => {
  it("keys new-thread drafts by project", () => {
    expect(draftKey("p", null)).toBe("new:p");
    expect(draftKey("p", "t")).toBe("t");
  });

  it("drops emptied drafts and the oldest over the limit", () => {
    expect(putDraft({ a: draft("x") }, "a", draft(""))).toEqual({});
    const kept = putDraft(
      { a: draft("a", 1), b: draft("b", 3) },
      "c",
      draft("c", 2),
      2,
    );
    expect(Object.keys(kept).sort()).toEqual(["b", "c"]);
  });

  it("joins two drafts", () => {
    expect(mergeDrafts(draft("a"), draft("b")).text).toBe("a\n\nb");
    expect(mergeDrafts(EMPTY_DRAFT, draft("b")).text).toBe("b");
  });

  it("forgets files too old to send", () => {
    const file = {
      storageId: "s" as Id<"_storage">,
      mimeType: "text/plain",
      name: "a.txt",
      size: 1,
      uploadedAt: 0,
    };
    expect(sendableAttachments([file], ATTACHMENT_SEND_TTL_MS - 1)).toEqual([
      file,
    ]);
    expect(sendableAttachments([file], ATTACHMENT_SEND_TTL_MS)).toEqual([]);
  });

  it("lets old drafts go when storage is full", () => {
    let saved = "";
    const storage = quotaSafeStorage(() => ({
      getItem: () => saved,
      removeItem: () => undefined,
      setItem: (_name, value) => {
        if (value.length > 200) throw new Error("QuotaExceededError");
        saved = value;
      },
    }));
    storage.setItem(
      "k",
      JSON.stringify({
        state: {
          drafts: {
            old: draft("o".repeat(100), 1),
            fresh: draft("f", 2),
          },
        },
        version: 0,
      }),
    );
    expect(Object.keys(JSON.parse(saved).state.drafts)).toEqual(["fresh"]);
  });
});
