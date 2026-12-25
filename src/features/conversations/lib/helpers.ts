/**
 * Helpers: a self-contained piece of a big task the agent hands to a second
 * agent with a context of its own, which returns a short report. Limits and
 * how a helper reads, shared by the agent loop, the chat and the tests.
 */
import { cutText } from "../../../../convex/lib/text";
import type { Message } from "../types";
import type { TokenUsage } from "./usage";

/** The tool the agent starts a helper with. */
export const HELPER_TOOL = "runHelper";

/**
 * Helpers one run may start. With the two limits below, this also keeps a run
 * well under Inngest's 1,000 steps and 32 MB of step results.
 */
export const MAX_HELPERS_PER_RUN = 6;
/** Research helpers at work at the same time; ones that edit work alone. */
export const MAX_HELPERS_AT_ONCE = 3;
/** Model calls of one helper; the last one only writes the report. */
export const MAX_HELPER_STEPS = 20;
/** Tool calls of one helper; past this it has to write its report. */
export const MAX_HELPER_CALLS = 40;
/** The most text one tool may answer a helper with. */
export const MAX_HELPER_TOOL_CHARS = 20_000;
/** The most of its report the agent gets back. */
export const MAX_HELPER_REPORT_CHARS = 6_000;

export type HelperRun = NonNullable<Message["helpers"]>[number];
export type HelperKind = HelperRun["kind"];

export const HELPER_KIND_LABEL: Record<HelperKind, string> = {
  research: "Research",
  work: "Edits files",
};

/** How a helper is doing: one its reply left running was stopped with it. */
export const helperState = (
  helper: Pick<HelperRun, "status">,
  replyRunning: boolean,
) =>
  helper.status === "running" && !replyRunning
    ? ("stopped" as const)
    : helper.status;

/** Several counts as one; no cost when one of them has no known price. */
export const sumUsage = (parts: TokenUsage[]): TokenUsage | undefined =>
  parts.length === 0
    ? undefined
    : parts
        .map(({ inputTokens, outputTokens, costUsd }) => ({
          inputTokens,
          outputTokens,
          costUsd,
        }))
        .reduce((total, part) => ({
          inputTokens: total.inputTokens + part.inputTokens,
          outputTokens: total.outputTokens + part.outputTokens,
          costUsd:
            total.costUsd === undefined || part.costUsd === undefined
              ? undefined
              : total.costUsd + part.costUsd,
        }));

/**
 * How many of `kinds`, from the first on, may start together: research
 * helpers next to each other do, up to `atOnce`; one that edits works alone.
 * Null is a call that couldn't be read, which starts nothing.
 */
export const helperBatchSize = (
  kinds: (HelperKind | null)[],
  atOnce: number,
) => {
  if (kinds[0] === "work") return 1;
  const work = kinds.indexOf("work");
  return Math.min(work === -1 ? kinds.length : work, atOnce);
};

const filesNote = (files: string[]) =>
  files.length > 0 ? `\n\nFiles it changed: ${files.join(", ")}.` : "";

/** What the agent reads once a helper is done. */
export const describeHelperReport = (
  title: string,
  report: string,
  files: string[],
) =>
  `The helper "${title}" finished. The user hasn't seen its report:\n\n${
    report.length > MAX_HELPER_REPORT_CHARS
      ? `${cutText(report, 0, MAX_HELPER_REPORT_CHARS)}\n… [report cut]`
      : report
  }${filesNote(files)}`;

/** What the agent reads when a helper didn't finish. */
export const describeHelperFailure = (
  title: string,
  error: string,
  files: string[],
) =>
  `Error: the helper "${title}" didn't finish: ${error}${filesNote(files)}\n\nCheck what it left behind, then do the rest yourself. Don't start the same helper again.`;
