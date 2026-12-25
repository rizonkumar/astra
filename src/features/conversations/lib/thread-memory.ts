/**
 * What a run remembers of its thread: recent messages word for word, older
 * ones as a summary. Pure, so the agent loop, /compact and the tests share it.
 */
import { plural } from "@/lib/format";

import { attachmentKind } from "../../../../convex/lib/attachments";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import { CONTEXT_MESSAGES } from "../constants";
import { escapeXmlText } from "./xml";
import { changedPaths } from "./work-log";

type Message = Doc<"messages">;

/** Messages kept word for word when older ones are summarised. */
const KEEP_MESSAGES = 6;
/** Unsummarised history above this share of the window is summarised early. */
const COMPACT_SHARE = 0.4;
/** The word-for-word part aims to stay under this share of the window. */
const KEEP_SHARE = 0.2;
/** Assumed when a model's window is unknown. */
export const DEFAULT_CONTEXT_LIMIT = 32_000;
const CHARS_PER_TOKEN = 4;

/** Limits on the transcript a summary is written from. */
const MAX_TRANSCRIPT_CHARS = 60_000;
const MAX_TRANSCRIPT_MESSAGE = 3_000;
const MIN_TRANSCRIPT_MESSAGE = 300;

const MAX_NOTED_FILES = 20;
const MAX_NOTED_COMMANDS = 5;

const listSome = (items: string[], max: number) =>
  items.length > max
    ? `${items.slice(0, max).join(", ")} and ${items.length - max} more`
    : items.join(", ");

/**
 * What a reply did that its text may not say: that it was stopped or failed,
 * and the files it changed. Null when there is nothing to add.
 */
export const describeReplyOutcome = (
  message: Pick<Message, "role" | "status" | "error" | "toolActivity">,
) => {
  if (message.role !== "assistant") return null;
  const activity = message.toolActivity ?? [];
  const files = changedPaths(activity);
  const unfinished =
    message.status === "cancelled" || message.status === "failed";
  const commands = unfinished
    ? activity
        .filter((item) => item.tool === "runCommand" && item.status === "ok")
        .map((item) => item.summary.replace(/^Ran /, ""))
    : [];
  const notes = [
    message.status === "cancelled" &&
      "The user stopped this reply before it was finished.",
    message.status === "failed" &&
      `This reply failed before it was finished${message.error ? ` (${message.error})` : ""}.`,
    files.length > 0 &&
      `Files it changed: ${listSome(files, MAX_NOTED_FILES)}.`,
    commands.length > 0 &&
      `Commands it ran: ${listSome(commands, MAX_NOTED_COMMANDS)}.`,
  ].filter(Boolean);
  return notes.length > 0 ? notes.join(" ") : null;
};

/** Whether a message says anything to a model or a summary. */
export const isUsable = (message: Message) =>
  message.role === "user"
    ? Boolean(message.content.trim() || message.attachments?.length)
    : message.status !== "processing" &&
      Boolean(message.content.trim() || describeReplyOutcome(message));

/** A message's text and its attached text files, which are sent with it. */
const sizeOf = (message: Message) =>
  (message.attachments ?? []).reduce(
    (sum, file) =>
      sum + (attachmentKind(file.mimeType) === "text" ? file.size : 0),
    message.content.length,
  );

const estimateTokens = (messages: Message[]) =>
  messages.reduce((sum, message) => sum + sizeOf(message), 0) / CHARS_PER_TOKEN;

/**
 * Splits a thread into the older part to summarise now and the recent part
 * to send word for word. `older` is empty while the thread is short enough.
 * The recent part starts at a user message and always has the latest one.
 */
export const splitHistory = (
  messages: Message[],
  contextLimit: number = DEFAULT_CONTEXT_LIMIT,
): { older: Message[]; recent: Message[] } => {
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  const fits =
    messages.length <= CONTEXT_MESSAGES &&
    estimateTokens(messages) <= contextLimit * COMPACT_SHARE;
  if (fits || lastUser <= 0) return { older: [], recent: messages };

  let start = messages.length;
  while (
    start > 0 &&
    messages.length - start < KEEP_MESSAGES &&
    estimateTokens(messages.slice(start - 1)) <= contextLimit * KEEP_SHARE
  ) {
    start -= 1;
  }
  // Start on a user turn, and never past the one being answered.
  while (start < lastUser && messages[start].role !== "user") start += 1;
  start = Math.min(start, lastUser);
  return { older: messages.slice(0, start), recent: messages.slice(start) };
};

/** Keeps the start and the end of a long text, where the point usually is. */
const clipMiddle = (text: string, max: number) => {
  if (text.length <= max) return text;
  const head = Math.ceil((max * 2) / 3);
  return `${cutText(text, 0, head)}\n[…]\n${cutText(text, text.length - (max - head))}`;
};

/** The messages as text for the summary, long ones shortened to fit. */
export const toTranscript = (
  messages: Message[],
  contextLimit: number = DEFAULT_CONTEXT_LIMIT,
) => {
  const usable = messages.filter(isUsable);
  const budget = Math.min(
    MAX_TRANSCRIPT_CHARS,
    (contextLimit * CHARS_PER_TOKEN) / 2,
  );
  const perMessage = Math.max(
    MIN_TRANSCRIPT_MESSAGE,
    Math.min(
      MAX_TRANSCRIPT_MESSAGE,
      Math.floor(budget / Math.max(1, usable.length)),
    ),
  );
  return usable
    .map((message) => {
      const outcome = describeReplyOutcome(message);
      const files = message.attachments ?? [];
      const images = files.filter(
        (file) => attachmentKind(file.mimeType) === "image",
      ).length;
      const others = files
        .filter((file) => attachmentKind(file.mimeType) !== "image")
        .map((file) => file.name);
      return [
        message.role === "user" ? "USER:" : "FLINT:",
        clipMiddle(message.content.trim(), perMessage),
        images > 0 && `[attached ${plural(images, "image")}]`,
        others.length > 0 && `[attached ${others.join(", ")}]`,
        outcome && `[${outcome}]`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
};

/** The summary as the block that opens the thread for the model. */
export const formatThreadSummary = (summary: string) =>
  `<earlier_messages>\nA summary of this thread's older messages, which are no longer included. It is background: files may have changed since, so read them before editing.\n\n${escapeXmlText(summary, "earlier_messages")}\n</earlier_messages>\n\n`;

/** Tells the model how the reply before this message ended. */
export const formatReplyOutcome = (outcome: string) =>
  `<previous_reply>\n${escapeXmlText(outcome, "previous_reply")}\n</previous_reply>\n\n`;

/** The prompt that folds `messages` into the summary so far. */
export const summaryPrompt = (
  messages: Message[],
  previous: string | undefined,
  contextLimit?: number,
) =>
  [
    previous &&
      `<summary_so_far>\n${escapeXmlText(previous, "summary_so_far")}\n</summary_so_far>`,
    `<transcript>\n${escapeXmlText(toTranscript(messages, contextLimit), "transcript")}\n</transcript>`,
    previous
      ? "Write one updated summary that merges the transcript into the summary so far."
      : "Write the summary of the transcript.",
  ]
    .filter(Boolean)
    .join("\n\n");
