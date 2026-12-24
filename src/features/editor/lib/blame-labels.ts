import type { FunctionReturnType } from "convex/server";

import { shortRelativeTime } from "@/features/agent/lib/relative-time";
import { formatDateTime } from "@/lib/format";
import { textChanges } from "@/lib/merge";

import type { api } from "../../../../convex/_generated/api";
import type { BlameLabel } from "../extensions/blame";

type BlameRuns = NonNullable<FunctionReturnType<typeof api.history.blame>>;

/** What the column says about each run of lines. */
export const blameLabels = (
  runs: BlameRuns,
  nameOf: (userId: string | null) => string | null,
  now: number,
): BlameLabel[] =>
  runs.map(({ lines, source, userId, createdAt }) => {
    const date = formatDateTime(createdAt);
    if (source === "early") {
      return {
        lines,
        name: "Earlier",
        when: "",
        title: `From before ${date}, the oldest version kept`,
        byAgent: false,
      };
    }
    let name = "Other";
    let title = `Changed outside the editor, e.g. by a pull or an undo, ${date}`;
    if (source === "agent") {
      name = "Agent";
      title = `The agent, ${date}`;
    } else if (source === "user") {
      name = nameOf(userId) ?? "Someone";
      title = `${name}, ${date}`;
    }
    return {
      lines,
      name,
      when: shortRelativeTime(createdAt, now),
      title,
      byAgent: source === "agent",
    };
  });

const normalize = (text: string) => text.replace(/\r\n/g, "\n");
const lineCount = (text: string) => text.split("\n").length;

/**
 * Labels of the server's text moved onto the editor's, where some lines may
 * not be saved yet. Null when they are of another version of the text.
 */
export const alignLabels = (
  labels: BlameLabel[],
  server: string,
  editor: string,
): BlameLabel[] | null => {
  const base = normalize(server);
  const known = labels.reduce((sum, { lines }) => sum + lines, 0);
  if (known !== (base === "" ? 0 : lineCount(base))) return null;
  if (base === editor) return labels;

  // One label per line, then the unsaved lines in their places.
  const perLine = labels.flatMap((label) =>
    Array.from({ length: label.lines }, () => label),
  );
  const unsaved: BlameLabel = {
    lines: 1,
    name: "You",
    when: "now",
    title: "You, just now",
    byAgent: false,
  };
  const lineAt = (offset: number) => lineCount(base.slice(0, offset)) - 1;
  const result: BlameLabel[] = [];
  let at = 0;
  for (const { from, to, insert } of textChanges(base, editor)) {
    const first = lineAt(from);
    for (; at < first; at++) result.push(perLine[at]);
    for (let i = 0; i < lineCount(insert); i++) result.push(unsaved);
    at = Math.max(at, lineAt(to) + 1);
  }
  result.push(...perLine.slice(at));

  const runs: BlameLabel[] = [];
  let previous: BlameLabel | null = null;
  for (const label of result) {
    if (label === previous) runs[runs.length - 1].lines++;
    else runs.push({ ...label, lines: 1 });
    previous = label;
  }
  return runs;
};
