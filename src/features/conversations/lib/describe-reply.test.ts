import { describe, expect, it } from "vitest";

import { describeLatestReply } from "./describe-reply";

const items = [{ question: "Which?", options: ["A"] }];

describe("describeLatestReply", () => {
  it("says when a running reply waits for the user", () => {
    expect(describeLatestReply({ status: "processing" })).toBe(
      "Flint is working on a reply.",
    );
    expect(
      describeLatestReply({ status: "processing", questions: { items } }),
    ).toBe("Flint is waiting for an answer.");
    expect(
      describeLatestReply({
        status: "processing",
        questions: { items, approval: { server: "Flint", tool: "run" } },
      } as Parameters<typeof describeLatestReply>[0]),
    ).toBe("Flint is waiting for approval.");
    expect(
      describeLatestReply({
        status: "processing",
        questions: { items, answers: ["A"] },
      }),
    ).toBe("Flint is working on a reply.");
  });

  it("says how a reply ended", () => {
    expect(describeLatestReply({ status: "completed" })).toBe("Flint replied.");
    expect(describeLatestReply({ status: "failed", error: "No key" })).toBe(
      "Reply failed: No key",
    );
    expect(describeLatestReply({ status: "cancelled" })).toBe("Reply stopped.");
    expect(describeLatestReply(undefined)).toBe("");
  });
});
