import type { Message } from "../types";

/** Screen-reader announcement for the newest reply's state. */
export const describeLatestReply = (
  message: Pick<Message, "status" | "error" | "questions"> | undefined,
) => {
  switch (message?.status) {
    case "processing": {
      const { questions } = message;
      if (!questions || questions.answers)
        return "Flint is working on a reply.";
      return questions.approval
        ? "Flint is waiting for approval."
        : "Flint is waiting for an answer.";
    }
    case "completed":
      return "Flint replied.";
    case "failed":
      return `Reply failed: ${message.error ?? "unknown error"}`;
    case "cancelled":
      return "Reply stopped.";
    default:
      return "";
  }
};
