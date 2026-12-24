import type { HighlightedLine } from "@/components/ai-elements/code/highlight";
import { splitAtMarks, type Mark } from "@/lib/diff-words";
import { cn } from "@/lib/utils";

/**
 * On top of the line's own tint, so what changed inside it stands out. In the
 * plain text colour: the grammar's colours are too faint on two tints.
 */
const MARK_STYLES = {
  add: "bg-diff-add/25 rounded-[2px] box-decoration-clone text-foreground!",
  del: "bg-diff-del/25 rounded-[2px] box-decoration-clone text-foreground!",
  context: undefined,
} as const;

/**
 * One line of a diff, coloured when its grammar is known, with the words that
 * changed inside it marked.
 */
export const LineText = ({
  text,
  tokens,
  marks,
  type = "context",
}: {
  text: string;
  tokens?: HighlightedLine;
  marks?: readonly Mark[];
  type?: keyof typeof MARK_STYLES;
}) => {
  const coloured: HighlightedLine = tokens?.length ? tokens : [[text, null]];
  if (!marks?.length) {
    return tokens?.length
      ? coloured.map(([part, className], index) => (
          <span key={index} className={className ?? undefined}>
            {part}
          </span>
        ))
      : text || " ";
  }
  return splitAtMarks(coloured, marks).map(
    ({ text: part, className, marked }, index) => (
      <span
        key={index}
        className={cn(className, marked && MARK_STYLES[type]) || undefined}
      >
        {part}
      </span>
    ),
  );
};
