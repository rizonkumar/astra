import { expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { sendOrDiscard } from "./send-or-discard";

const threadId = "thread" as Id<"conversations">;
const failing = () => Promise.reject(new Error("no key"));

it("takes the thread away when its message wasn't sent", async () => {
  const discard = vi.fn().mockResolvedValue(true);
  await expect(sendOrDiscard(threadId, failing, discard)).rejects.toThrow(
    "no key",
  );
  expect(discard).toHaveBeenCalledWith({ threadId });
});

it("goes on when the message was saved there", async () => {
  await sendOrDiscard(threadId, failing, async () => false);
});

it("leaves a thread alone whose message was sent", async () => {
  const discard = vi.fn();
  await sendOrDiscard(threadId, async () => undefined, discard);
  expect(discard).not.toHaveBeenCalled();
});
