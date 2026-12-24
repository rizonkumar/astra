/** Writes a thread out as Markdown. Pure; the texts come redacted. */

export interface CopiedTurn {
  role: "user" | "assistant";
  at: number;
  /** Who wrote a prompt; null when it was the reader, or it's a reply. */
  author: string | null;
  text: string;
  attachments: number;
  outcome: "completed" | "stopped" | "failed" | "running";
  error?: string;
}

export interface CopiedThread {
  title: string;
  turns: CopiedTurn[];
}

const formatTime = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** A name or title on one line, read as text and not as Markdown. */
const plain = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>#]/g, "\\$&");

/** Closes a code block that was left open, which would swallow what follows. */
export const closeFence = (text: string) => {
  let open: string | null = null;
  for (const line of text.split("\n")) {
    const [, fence, rest] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (!fence) continue;
    if (open === null) {
      if (fence[0] === "~" || !rest.includes("`")) open = fence;
    } else if (
      fence[0] === open[0] &&
      fence.length >= open.length &&
      !rest.trim()
    ) {
      open = null;
    }
  }
  return open === null ? text : `${text}\n${open}`;
};

const noteOf = ({ outcome, error, attachments }: CopiedTurn) => {
  if (attachments > 0) {
    return `_${attachments} attachment${attachments === 1 ? "" : "s"}, not included_`;
  }
  if (outcome === "running") return "_Still working when this was copied_";
  if (outcome === "stopped") return "_Stopped_";
  if (outcome !== "failed") return "";
  return error ? `_Failed:_ ${closeFence(error)}` : "_Failed_";
};

/** `reader` is the name of whoever copies it, over their own prompts. */
export const threadToMarkdown = (
  { title, turns }: CopiedThread,
  reader: string,
  timeOf: (at: number) => string = formatTime,
) => {
  const parts = turns.map((turn) => {
    const name = turn.role === "assistant" ? "Agent" : (turn.author ?? reader);
    return [
      `## ${plain(name)} · ${timeOf(turn.at)}`,
      closeFence(turn.text.trim()),
      noteOf(turn),
    ]
      .filter(Boolean)
      .join("\n\n");
  });
  return `${[`# ${plain(title)}`, ...parts].join("\n\n")}\n`;
};

/** A file name every system takes. */
export const markdownFileName = (title: string) => {
  const name = title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+/, "");
  const short = [...name]
    .slice(0, 80)
    .join("")
    .replace(/[\s.-]+$/, "");
  return `${short || "thread"}.md`;
};
