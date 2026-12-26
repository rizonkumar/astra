import { describe, expect, it } from "vitest";

import { api } from "../../convex/_generated/api";
import { tailOutput } from "../../convex/lib/commands";
import { capReasoning } from "../../convex/lib/liveReplies";
import { capped } from "../../convex/lib/reviewLimits";
import { searchSnippet } from "../../convex/lib/searchSnippet";
import { cutText } from "../../convex/lib/text";
import { seedProject } from "./seed";
import { OWNER, setup } from "./setup";

/** Cut at any even or odd place, one of these two is cut inside an emoji. */
const party = (count: number) => ["", "a"].map((a) => a + "🎉".repeat(count));

/** Convex refuses strings with half an emoji ("unpaired surrogates"). */
const isWhole = (value: unknown) => !/\\ud[89a-f]/i.test(JSON.stringify(value));

describe("text cut to its limit", () => {
  it.each(party(150_000))("never ends in half an emoji", (text) => {
    expect(isWhole(cutText(text, 0, 101))).toBe(true);
    expect(isWhole(cutText(text, -101))).toBe(true);
    expect(isWhole(capped(text))).toBe(true);
    expect(isWhole(capReasoning(text))).toBe(true);
    expect(isWhole(tailOutput(text))).toBe(true);
    expect(isWhole(searchSnippet(`${text} party`, "party"))).toBe(true);
    expect(isWhole(searchSnippet(text, "party"))).toBe(true);
  });

  it("keeps whole ones, and text without any", () => {
    expect(cutText("a🎉b", 0, 3)).toBe("a🎉");
    expect(cutText("a🎉b", 1)).toBe("🎉b");
    expect(cutText("plain", 1, 3)).toBe("la");
  });

  it.each(party(500))(
    "doesn't break the board of the project",
    async (text) => {
      const env = setup();
      const projectId = await seedProject(env);
      const conversationId = await env.asOwner.mutation(
        api.conversations.create,
        { projectId, title: "Party" },
      );
      await env.t.run((ctx) =>
        ctx.db.insert("messages", {
          conversationId,
          projectId,
          role: "assistant",
          content: text,
          status: "completed",
          userId: OWNER,
        }),
      );
      const board = await env.asOwner.query(api.threadBoard.board);
      expect(JSON.stringify(board)).toContain("🎉");
      expect(isWhole(board)).toBe(true);
    },
  );
});
