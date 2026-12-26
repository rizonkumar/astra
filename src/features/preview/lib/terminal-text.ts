/** A line starts over: drawn over by what follows, or already wiped (`\0`). */
const TO_START = /\u001b\[[01]?G/g;
const WIPED = /\r\u001b\[[02]?K|\u001b\[2K/g;

const ESCAPES = new RegExp(
  [
    // Colours and cursor moves.
    String.raw`\u001b\[[0-9;?<=>]*[ -/]*[@-~]`,
    // Links and titles; a bell or `ESC \` ends them.
    String.raw`\u001b[\]PX^_][^\u0007\u001b]*(?:\u0007|\u001b\\)?`,
    // Character sets, and codes of one letter.
    String.raw`\u001b[ -/]*[0-~]`,
  ].join("|"),
  "g",
);

const lastState = (line: string) => {
  // The cursor went back and nothing was written over it yet.
  const text = line.replace(/\r+$/, "");
  return text.slice(text.lastIndexOf("\r") + 1).replaceAll("\0", "");
};

/**
 * Terminal output as plain text for the agent and the work log: escape codes
 * removed and spinner redraws (`\r`) collapsed to their final state.
 */
export const toPlainText = (output: string) =>
  output
    .replace(TO_START, "\r")
    .replace(WIPED, "\r\0")
    .replace(ESCAPES, "")
    .split("\n")
    .map(lastState)
    .join("\n");
