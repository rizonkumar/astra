/** ArrowUp / ArrowDown through a thread's earlier prompts. */

interface RecallInput {
  /** Oldest first. */
  prompts: readonly string[];
  /** The prompt recalled last, or null. */
  index: number | null;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  key: "ArrowUp" | "ArrowDown";
}

/** Whether the input still holds the recalled prompt, untouched. */
export const isRecalled = (
  prompts: readonly string[],
  index: number | null,
  value: string,
) => index !== null && prompts[index] === value;

/**
 * What the key puts in the input, or null to let it move the caret. Up starts
 * from an empty input. After that the keys walk the history only from the
 * ends of the text, so a prompt of several lines can still be moved through.
 */
export const recallPrompt = ({
  prompts,
  index,
  value,
  selectionStart,
  selectionEnd,
  key,
}: RecallInput): { index: number | null; value: string } | null => {
  const up = key === "ArrowUp";
  if (!isRecalled(prompts, index, value)) {
    if (!up || value !== "" || prompts.length === 0) return null;
    const last = prompts.length - 1;
    return { index: last, value: prompts[last] };
  }
  if (selectionStart !== selectionEnd) return null;
  const atStart = selectionStart === 0;
  const atEnd = selectionStart === value.length;
  if (up ? !(atStart || (atEnd && !value.includes("\n"))) : !atEnd) return null;

  const next = index! + (up ? -1 : 1);
  if (next < 0) return null;
  if (next >= prompts.length) return { index: null, value: "" };
  return { index: next, value: prompts[next] };
};

/** The user's prompts in order, without immediate repeats. */
export const promptsOf = (
  messages: readonly { role: string; content: string }[],
) =>
  messages.reduce<string[]>((prompts, { role, content }) => {
    if (role === "user" && content && content !== prompts.at(-1)) {
      prompts.push(content);
    }
    return prompts;
  }, []);
