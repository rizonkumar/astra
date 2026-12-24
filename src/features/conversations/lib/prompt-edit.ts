/** Editing an earlier prompt in place. Pure. */
import type { Id } from "../../../../convex/_generated/dataModel";
import type { Message, MessageAttachment } from "../types";
import { isEmptyDraft, type ThreadDraft } from "./drafts";

export const editDraftKey = (messageId: Id<"messages">) => `edit:${messageId}`;

type Prompt = Pick<Message, "content" | "context" | "attachments">;

/** The prompt as a draft. Its files stay on the message: see `keptFiles`. */
export const promptDraft = ({ content, context }: Prompt): ThreadDraft => ({
  text: content,
  paths: context?.paths ?? [],
  snippets: context?.snippets ?? [],
  attachments: [],
  updatedAt: 0,
});

export const fileIds = ({ attachments }: Prompt) =>
  (attachments ?? []).map((file) => file.storageId);

/** The files that go with one: a Figma frame is its picture and its outline. */
export const withItsFrame = (
  files: readonly MessageAttachment[],
  storageId: Id<"_storage">,
) => {
  const figma = files.find((file) => file.storageId === storageId)?.figma;
  if (!figma) return [storageId];
  return files
    .filter(
      (file) =>
        file.figma?.fileKey === figma.fileKey &&
        file.figma.nodeId === figma.nodeId,
    )
    .map((file) => file.storageId);
};

/** Whether anything about the prompt is different now. */
export const isEdited = (
  prompt: Prompt,
  draft: ThreadDraft,
  kept: readonly Id<"_storage">[],
) => {
  const before = promptDraft(prompt);
  return (
    draft.text !== before.text ||
    draft.paths.join("\n") !== before.paths.join("\n") ||
    draft.snippets.length !== before.snippets.length ||
    draft.attachments.length > 0 ||
    kept.length !== fileIds(prompt).length
  );
};

/** Whether there is something to send; spaces alone don't count. */
export const canSendEdit = (draft: ThreadDraft, files: number) =>
  files > 0 ||
  !isEmptyDraft({ ...draft, text: draft.text.trim(), paths: [], snippets: [] });

/** What sending an edited prompt does, said before it is sent. */
export const describeEdit = ({
  onBranch,
  running,
  queued,
}: {
  onBranch: boolean;
  running: boolean;
  queued: number;
}) =>
  [
    "Sends in a new thread that starts with everything before this message. This thread stays as it is.",
    onBranch
      ? "The new thread gets a branch of its own."
      : "The new thread works on the project's files as they are now.",
    running && "The reply that is running goes on here.",
    queued > 0 &&
      (queued === 1
        ? "Your queued message stays here."
        : "Your queued messages stay here."),
  ]
    .filter(Boolean)
    .join(" ");
