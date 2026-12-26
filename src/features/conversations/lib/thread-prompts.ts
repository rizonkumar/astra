import type { Message } from "../types";
import { splitQuotes } from "./quote";

/** Fewer prompts than this are quicker to scroll to than to pick. */
const MIN_PROMPTS = 3;
/** Marks on the rail; a longer thread shows the ones around the current. */
export const MAX_MARKS = 24;
const MAX_LABEL = 160;

type PromptFields = Pick<Message, "role" | "content" | "attachments">;

export const promptsIn = <T extends PromptFields>(messages: readonly T[]) =>
  messages.filter((message) => message.role === "user");

/** Whether the thread is long enough to offer "Jump to a prompt". */
export const hasPromptList = (thread: {
  messages: readonly PromptFields[];
  canLoadEarlier: boolean;
  loadingEarlier: boolean;
}) =>
  promptsIn(thread.messages).length >= MIN_PROMPTS ||
  (thread.messages.length > 0 &&
    (thread.canLoadEarlier || thread.loadingEarlier));

/** What someone wrote, rather than what they quoted, when there are both. */
const ownWords = (content: string) => {
  const parts = splitQuotes(content);
  const own = parts.filter(({ quote }) => !quote);
  return (own.length > 0 ? own : parts).map(({ text }) => text).join(" ");
};

/** A prompt on one line; its files' names when it has no text. */
export const promptLabel = ({ content, attachments }: PromptFields) =>
  ownWords(content)
    .slice(0, MAX_LABEL * 2)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LABEL) ||
  attachments?.map(({ name }) => name).join(", ") ||
  "Empty message";

/**
 * Which prompt is being read: the last one that starts above `line`, or the
 * first. At the end of the thread it is the last one, which may be too short
 * to get up to the line.
 */
export const currentPrompt = (
  tops: readonly number[],
  line: number,
  atEnd: boolean,
) => {
  if (atEnd) return tops.length - 1;
  return Math.max(
    0,
    tops.findLastIndex((top) => top <= line),
  );
};

/** The first and last+1 prompt that get a mark on the rail. */
export const markedPrompts = (
  count: number,
  current: number,
  max = MAX_MARKS,
): [from: number, to: number] => {
  if (count <= max) return [0, count];
  const from = Math.min(
    count - max,
    Math.max(0, current - Math.floor(max / 2)),
  );
  return [from, from + max];
};
