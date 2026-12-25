import { FLINT_DIR } from "@/features/preview/lib/branch-workspace";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";

import { isSameFormat, LOCK_COMMANDS, type LockFile } from "./lock-files";

/** A folder of its own, so the preview's packages stay as they are. */
const FOLDER = `${FLINT_DIR}/lock`;

type Container = Pick<
  PreviewRuntime,
  "installedFiles" | "removeToolFile" | "runUserCommand" | "writeToolFile"
>;

/** The end of what the package manager printed, which says what went wrong. */
const lastLines = (output: string) =>
  output
    .split("\n")
    .map((line) => line.replace(/^npm (?:error|ERR!)\s*/, "").trim())
    .filter((line) => line && !/complete log of this run|debug-\d/.test(line))
    .slice(0, 2)
    .join(" ");

/**
 * The lock file's text for `manifest`, made by the project's own package
 * manager in the browser's container. Versions it already holds stay.
 */
export const updateLock = async (
  runtime: Container,
  lock: LockFile,
  manifest: string,
  files: ReadonlyMap<string, string>,
): Promise<string> => {
  if (lock.kind === "bun") throw new Error("Bun doesn't run in the browser.");
  const command = LOCK_COMMANDS[lock.kind];
  await runtime.removeToolFile(FOLDER);
  try {
    await runtime.writeToolFile(`${FOLDER}/package.json`, manifest);
    await runtime.writeToolFile(`${FOLDER}/${lock.path}`, lock.text);
    // It can name another registry.
    const settings = files.get(".npmrc");
    if (settings !== undefined) {
      await runtime.writeToolFile(`${FOLDER}/.npmrc`, settings);
    }
    const { exitCode, output } = await runtime.runUserCommand(
      `cd ${FOLDER} && ${command}`,
      command,
      new AbortController().signal,
    );
    if (exitCode !== 0) {
      throw new Error(lastLines(output) || `It ended with code ${exitCode}.`);
    }
    const updated = await runtime
      .installedFiles()
      ?.readFile(`${FOLDER}/${lock.path}`);
    if (!updated) throw new Error("The preview's container was restarted.");
    if (!isSameFormat(lock, updated)) {
      throw new Error(
        `The ${lock.kind} in the browser writes another format than this project's.`,
      );
    }
    return lock.text.includes("\r\n")
      ? updated.replace(/\r?\n/g, "\r\n")
      : updated;
  } finally {
    await runtime.removeToolFile(FOLDER).catch(() => undefined);
  }
};
