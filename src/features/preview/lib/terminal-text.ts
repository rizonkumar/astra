const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;

/**
 * Terminal output as plain text for the agent and the work log: escape codes
 * removed and spinner redraws (`\r`) collapsed to their final state.
 */
export const toPlainText = (output: string) =>
  output
    .replace(ANSI_PATTERN, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .join("\n");
