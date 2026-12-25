/** Turns a host's raw build log into the short, safe text Flint keeps. */
import {
  isPublicName,
  redactEnv,
  type EnvVars,
} from "@/features/env/lib/env-vars";
import { toPlainText } from "@/features/preview/lib/terminal-text";
import { createRedactor, variablesOf } from "@/features/sharing/lib/redact";
import { redactSecrets } from "@/lib/redact-secrets";
import { plural } from "@/lib/format";

import { cutText } from "../../../../convex/lib/text";

/** What is kept, within the deployment's own log cap (`convex/deployments.ts`). */
const MAX_CHARS = 7_500;
/** Leaves room for the reason within the lines "Fix with agent" sends. */
const MAX_LINES = 110;
const MAX_LINE_CHARS = 400;
/** Only this much of the end is looked at. */
const MAX_RAW_CHARS = 2_000_000;
/** Kept around the first error when it is far from the end. */
const LINES_BEFORE = 3;
const HEAD_LINES = 40;

const ERROR_LINE =
  /(?:^|[\s[(])(?:\w*Error|fatal|failed|ERR!|ELIFECYCLE)(?=[\s:!\])]|$)|\b(?:module not found|cannot find (?:module|name|package)|could not resolve|can't resolve|command not found|exited with (?:code )?[1-9])/i;

/** Whether a line of a build log says what went wrong. */
export const isErrorLine = (line: string) => ERROR_LINE.test(line);

// A title or link sequence closed by ESC \ instead of BEL.
const OSC = /\u001b\][^\u0007\u001b]*\u001b\\/g;
// Control characters left over; tabs and line breaks stay.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/** Multi-line values (keys, certificates) are printed a line at a time. */
const withLines = (env: EnvVars): EnvVars =>
  Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => [
      [name, value],
      ...value
        .split(/\r?\n/)
        .filter((line) => line !== value)
        .map((line, index) => [`${name}\n${index}`, line.trim()]),
    ]),
  );

/** Removes the deploy token, the project's variables and other credentials. */
export const redactBuildText = (
  text: string,
  { token, env }: { token: string; env: EnvVars },
) => {
  // Every form a value can have: short, encoded, in JSON, cut by a line's end.
  const redact = createRedactor({
    variables: variablesOf(env).filter(({ name }) => !isPublicName(name)),
    values: [token],
  });
  return redactSecrets(
    redact(redactEnv(text, withLines(env)), { code: true }),
    [token],
  );
};

/** Plain lines: no colours, redraws, control characters or trailing blanks. */
export const cleanLog = (raw: string) => {
  let text = raw;
  if (text.length > MAX_RAW_CHARS) {
    text = text.slice(-MAX_RAW_CHARS);
    // The first line was cut, maybe in the middle of a secret.
    const firstBreak = text.indexOf("\n");
    text = firstBreak === -1 ? "" : text.slice(firstBreak + 1);
  }
  return toPlainText(text.replace(OSC, "")).replace(CONTROL, "").trimEnd();
};

const lastFitting = (lines: string[], maxLines: number, maxChars: number) => {
  let chars = 0;
  let start = lines.length;
  while (start > 0 && lines.length - start < maxLines) {
    chars += lines[start - 1].length + 1;
    if (chars > maxChars) break;
    start -= 1;
  }
  return start;
};

/**
 * The end of a log. When the first error is further up than that, the lines
 * around it are kept too: what follows is often only its consequences.
 */
export const focusLog = (log: string) => {
  const lines = log
    .split("\n")
    .map((line) =>
      line.length > MAX_LINE_CHARS
        ? `${cutText(line, 0, MAX_LINE_CHARS)}…`
        : line,
    );
  const tailStart = lastFitting(lines, MAX_LINES, MAX_CHARS);
  if (tailStart === 0) return lines.join("\n");

  const error = lines.findIndex(isErrorLine);
  if (error === -1 || error >= tailStart) {
    return lines.slice(tailStart).join("\n");
  }
  const from = Math.max(0, error - LINES_BEFORE);
  const head: string[] = [];
  let headChars = 0;
  for (const line of lines.slice(from, from + HEAD_LINES)) {
    headChars += line.length + 1;
    if (headChars > MAX_CHARS / 2) break;
    head.push(line);
  }
  const headEnd = from + head.length;
  const rest = lines.slice(headEnd);
  const restStart = lastFitting(
    rest,
    MAX_LINES - head.length - 1,
    MAX_CHARS - headChars - 40,
  );
  const gap =
    restStart > 0 ? [`… ${plural(restStart, "line")} left out …`] : [];
  return [...head, ...gap, ...rest.slice(restStart)].join("\n");
};

/** A raw log as it is stored: cleaned, then redacted, then cut. */
export const toStoredLog = (
  raw: string,
  secrets: { token: string; env: EnvVars },
) => focusLog(redactBuildText(cleanLog(raw), secrets));
