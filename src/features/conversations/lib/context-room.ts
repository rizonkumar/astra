import type { ModelMessage } from "ai";

/** A rough count; code has a little less. */
const CHARS_PER_TOKEN = 4;
/** For a model whose window isn't known. */
const DEFAULT_CONTEXT_TOKENS = 128_000;

/** One answer to a tool call may take this much of the window. */
const OUTPUT_SHARE = 0.4;
/** Old answers are dropped once the conversation takes more than this… */
const FULL_SHARE = 0.75;
/** …until it takes no more than this, so it isn't needed every turn. */
const ROOMY_SHARE = 0.5;
/** What stays word for word: the answers the model is working with. */
const KEPT_TOOL_MESSAGES = 1;
/** Shorter answers aren't worth dropping. */
const MIN_DROPPED_CHARS = 500;

const DROPPED =
  "[Left out to save room. Call the tool again if you still need this.]";

const charsOf = (contextLimit: number | undefined, share: number) =>
  Math.floor(
    (contextLimit ?? DEFAULT_CONTEXT_TOKENS) * CHARS_PER_TOKEN * share,
  );

/** The most text one tool call may answer a model with. */
export const maxToolOutputChars = (contextLimit: number | undefined) =>
  charsOf(contextLimit, OUTPUT_SHARE);

/** The text of a message; images are counted by the provider, not by size. */
const sizeOf = (message: ModelMessage) =>
  typeof message.content === "string"
    ? message.content.length
    : JSON.stringify(message.content, (key, value: unknown) =>
        key === "image" || key === "data" ? undefined : value,
      ).length;

/**
 * Replaces the oldest tool results in `messages` with a note when a long run
 * is about to outgrow the model's window, which would end it with an error.
 */
export const dropOldToolResults = (
  messages: ModelMessage[],
  contextLimit: number | undefined,
) => {
  let size = messages.reduce((sum, message) => sum + sizeOf(message), 0);
  if (size <= charsOf(contextLimit, FULL_SHARE)) return;
  const target = charsOf(contextLimit, ROOMY_SHARE);
  const answers = messages.filter((message) => message.role === "tool");
  for (const message of answers.slice(0, -KEPT_TOOL_MESSAGES)) {
    for (const part of message.content) {
      if (size <= target) return;
      if (part.type !== "tool-result" || part.output.type !== "text") continue;
      const saved = part.output.value.length - DROPPED.length;
      if (saved < MIN_DROPPED_CHARS) continue;
      part.output = { type: "text", value: DROPPED };
      size -= saved;
    }
  }
};
