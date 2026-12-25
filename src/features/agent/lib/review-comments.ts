/** Comments the user leaves on lines of a diff, sent to the agent together. */
import type { DiffLine } from "@/lib/diff";

import { cutText } from "../../../../convex/lib/text";

export interface ReviewComment {
  id: string;
  path: string;
  /** Which side `line` counts on: removed lines only exist in the old file. */
  side: "new" | "old";
  line: number;
  /** The line's text, so the agent finds it after the file moved on. */
  code: string;
  text: string;
}

/** Where a comment on `line` of the diff belongs. */
export const placeOf = (
  line: DiffLine,
): Pick<ReviewComment, "side" | "line"> =>
  line.newNo !== undefined
    ? { side: "new", line: line.newNo }
    : { side: "old", line: line.oldNo ?? 1 };

export const placeKey = ({
  side,
  line,
}: Pick<ReviewComment, "side" | "line">) => `${side}:${line}`;

export const MAX_REVIEW_COMMENTS = 30;
export const MAX_COMMENT_CHARS = 1000;
const MAX_CODE_CHARS = 200;
/** Under what one message may hold (see `/api/messages`). */
const MAX_PROMPT_CHARS = 19_000;

const clip = (text: string, max: number) =>
  text.length > max ? `${cutText(text, 0, max)}…` : text;

/** The message that asks the agent to work through the comments. */
export const reviewPrompt = (comments: ReviewComment[]) => {
  const paths = [...new Set(comments.map((comment) => comment.path))];
  const files = paths.map((path) => {
    const items = comments
      .filter((comment) => comment.path === path)
      .sort((a, b) => a.line - b.line)
      .map(({ line, side, code, text }) => {
        const where =
          side === "old" ? `Line ${line} before the change` : `Line ${line}`;
        const quoted = code.trim()
          ? `\n  \`${clip(code.trim(), MAX_CODE_CHARS).replaceAll("`", "'")}\``
          : "";
        return `- ${where}:${quoted}\n  ${text.trim().replaceAll("\n", "\n  ")}`;
      });
    return `${path}\n${items.join("\n")}`;
  });
  return [
    `I reviewed your changes and left ${comments.length === 1 ? "a comment" : `${comments.length} comments`}. Work through ${comments.length === 1 ? "it" : "each one"}. If you disagree with one, leave the code as it is and tell me why.`,
    ...files,
  ].join("\n\n");
};

/** The first comments that fit in one message, in order; the rest wait. */
export const fittingComments = (comments: ReviewComment[]) => {
  let count = comments.length;
  while (
    count > 1 &&
    reviewPrompt(comments.slice(0, count)).length > MAX_PROMPT_CHARS
  ) {
    count -= 1;
  }
  return comments.slice(0, count);
};

/** Marks the box a comment is written in. */
export const COMMENT_EDITOR_ATTRIBUTE = "data-comment-editor";

/**
 * For a dialog or drawer's `onEscapeKeyDown`. Radix hears Escape before the
 * comment box does, so without this it closes everything around the box
 * instead of only cancelling the comment.
 */
export const keepEscapeForComment = (event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) => {
  const target = event.target as Partial<Element> | null;
  if (target?.closest?.(`[${COMMENT_EDITOR_ATTRIBUTE}]`))
    event.preventDefault();
};
