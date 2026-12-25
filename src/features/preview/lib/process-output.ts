import type { WebContainerProcess } from "@webcontainer/api";

/** How long the output of a process that ended may still take to arrive. */
const LAST_OUTPUT_MS = 500;

/**
 * Waits for the last output of a process that ended, given the end of its
 * output. Not for long: a program it left running can keep the output open.
 */
export const lastOutput = async (read: Promise<unknown>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    read,
    new Promise((resolve) => {
      timer = setTimeout(resolve, LAST_OUTPUT_MS);
    }),
  ]);
  clearTimeout(timer);
};

/** Passes on what a process prints; gives its exit code after the last of it. */
export const readUntilExit = async (
  process: Pick<WebContainerProcess, "output" | "exit">,
  write: (data: string) => void,
) => {
  const read = process.output
    .pipeTo(new WritableStream({ write }))
    .catch(() => undefined);
  const code = await process.exit;
  await lastOutput(read);
  return code;
};
