import { describe, expect, it } from "vitest";

import { ATTACHMENT_SEND_TTL_MS } from "../../../../convex/lib/attachments";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  draftKey,
  draftsFor,
  retargetUploads,
  EMPTY_DRAFT,
  hasDraft,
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

  it("sends uploads under way into the thread that opened", () => {
    expect(
      retargetUploads(
        [{ draft: "pending:p" }, { draft: "other" }],
        "pending:p",
        "t",
      ),
    ).toEqual([{ draft: "t" }, { draft: "other" }]);
  });

  it("shows drafts only to whoever wrote them", () => {
    const saved = { owner: "a", drafts: { t: draft("secret") } };
    expect(draftsFor(saved, "a").drafts).toBe(saved.drafts);
    expect(draftsFor(saved, "b")).toEqual({ owner: "b", drafts: {} });
    expect(draftsFor(saved, null)).toEqual({ owner: null, drafts: {} });
    expect(draftsFor({ ...saved, owner: null }, "a").drafts).toBe(saved.drafts);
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

describe("hasDraft", () => {
  it("needs something to send", () => {
    expect(hasDraft(undefined)).toBe(false);
    expect(hasDraft(EMPTY_DRAFT)).toBe(false);
    expect(hasDraft({ ...EMPTY_DRAFT, text: " \n" })).toBe(false);
    expect(hasDraft({ ...EMPTY_DRAFT, text: "a" })).toBe(true);
    expect(hasDraft({ ...EMPTY_DRAFT, paths: ["a.ts"] })).toBe(true);
  });
});
