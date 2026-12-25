import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * Sends the first message of a thread made for it. When that fails the thread
 * goes away again; it stays when the message was saved and only its run
 * couldn't start, as the reply there says why.
 */
export const sendOrDiscard = async (
  threadId: Id<"conversations">,
  send: () => Promise<unknown>,
  discard: (args: { threadId: Id<"conversations"> }) => Promise<boolean>,
) => {
  try {
    await send();
  } catch (error) {
    if (await discard({ threadId }).catch(() => true)) throw error;
  }
};
