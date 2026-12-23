import type { Doc } from "../../../../convex/_generated/dataModel";

type Message = Pick<Doc<"messages">, "role" | "userId" | "attachments">;

/**
 * The Figma files with a frame that `userId` attached to these messages. A
 * frame someone else attached doesn't count: their link would be read with
 * this person's token.
 */
export const figmaFilesOf = (messages: Message[], userId: string) => [
  ...new Set(
    messages
      .filter((m) => m.role === "user" && m.userId === userId)
      .flatMap((m) =>
        (m.attachments ?? []).flatMap((file) => file.figma?.fileKey ?? []),
      ),
  ),
];
