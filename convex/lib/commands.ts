/**
 * Limits for agent commands run in the browser WebContainer, shared by the
 * Convex functions, the agent and the runner tab.
 */

import { cutText } from "./text";

/** Output kept per command (the tail; errors are usually at the end). */
export const MAX_COMMAND_OUTPUT_CHARS = 16_000;

/** Commands one agent run may queue. */
export const MAX_COMMANDS_PER_RUN = 15;

/** Type checks one agent run may queue; they cost a few seconds each. */
export const MAX_CHECKS_PER_RUN = 10;

/** Looks at the preview one agent run may take; each screenshot costs tokens. */
export const MAX_VIEWS_PER_RUN = 6;

/** Clicks and keystrokes in one look. */
export const MAX_STEPS_PER_VIEW = 12;

/** How often a tab that can run commands reports in. */
export const RUNNER_HEARTBEAT_MS = 10_000;

/** A runner that has not reported in this long is considered gone. */
export const RUNNER_STALE_MS = 30_000;

/** Keeps the last `MAX_COMMAND_OUTPUT_CHARS` of `output`. */
export const tailOutput = (output: string) =>
  output.length > MAX_COMMAND_OUTPUT_CHARS
    ? `… [earlier output trimmed]\n${cutText(output, -MAX_COMMAND_OUTPUT_CHARS)}`
    : output;

/** The runner stops a command after this long and reports what it printed. */
export const COMMAND_TIMEOUT_MS = 4 * 60_000;
