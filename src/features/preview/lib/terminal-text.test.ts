import { describe, expect, it } from "vitest";

import { toPlainText } from "./terminal-text";

const LINK = (end: string) =>
  `\u001b]8;;https://vite.dev${end}docs\u001b]8;;${end}`;

describe("terminal output as plain text", () => {
  it("drops colours, and links however they end", () => {
    expect(toPlainText("\u001b[31mfailed\u001b[39m")).toBe("failed");
    expect(toPlainText(`see ${LINK("\u0007")} now`)).toBe("see docs now");
    expect(
      toPlainText(`see ${LINK("\u001b\\")}, not lost, ${LINK("\u0007")}`),
    ).toBe("see docs, not lost, docs");
  });

  it("drops the codes that aren't colours", () => {
    expect(toPlainText("\u001b(Ba\u001b7b\u001b8c\u001b[>4;2md")).toBe("abcd");
  });

  it("keeps the last state of a line that is drawn over", () => {
    expect(toPlainText("10%\r50%\r100%\ndone")).toBe("100%\ndone");
    // npm goes back to the first column instead.
    expect(toPlainText("\\\u001b[1G\u001b[0K|\u001b[1G\u001b[0Kadded 3")).toBe(
      "added 3",
    );
    expect(toPlainText("50%\u001b[2K\rdone\n|\u001b[1G\u001b[0K")).toBe(
      "done\n",
    );
  });

  it("keeps a line whose cursor went back and wrote nothing yet", () => {
    expect(toPlainText("Error: no such file\r")).toBe("Error: no such file");
    expect(toPlainText("one\r\r\ntwo\r\n")).toBe("one\ntwo\n");
  });
});
