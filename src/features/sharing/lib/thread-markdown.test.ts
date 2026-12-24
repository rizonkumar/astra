import { describe, expect, it } from "vitest";

import {
  closeFence,
  markdownFileName,
  threadToMarkdown,
  type CopiedTurn,
} from "./thread-markdown";

const turn = (fields: Partial<CopiedTurn>): CopiedTurn => ({
  role: "assistant",
  at: 1,
  author: null,
  text: "",
  attachments: 0,
  outcome: "completed",
  ...fields,
});
const write = (title: string, ...turns: CopiedTurn[]) =>
  threadToMarkdown({ title, turns }, "Me", (at) => `t${at}`);

describe("threadToMarkdown", () => {
  it("writes prompts and replies in order with names and times", () => {
    expect(
      write(
        "Fix  the\nlogin",
        turn({ role: "user", text: "Please fix it " }),
        turn({ at: 2, text: "Done:\n\n- one" }),
        turn({ at: 3, role: "user", author: "Ada L", text: "Thanks" }),
      ),
    ).toBe(
      "# Fix the login\n\n## Me · t1\n\nPlease fix it\n\n## Agent · t2\n\nDone:\n\n- one\n\n## Ada L · t3\n\nThanks\n",
    );
  });

  it("says what isn't in the text", () => {
    const text = write(
      "*T*",
      turn({ role: "user", text: "Look", attachments: 2 }),
      turn({ outcome: "stopped", text: "Half" }),
      turn({ outcome: "failed", error: "No credit" }),
      turn({ outcome: "running" }),
    );
    expect(text).toContain("# \\*T\\*\n");
    expect(text).toContain("Look\n\n_2 attachments, not included_");
    expect(text).toContain("Half\n\n_Stopped_");
    expect(text).toContain("_Failed:_ No credit");
    expect(text).toContain("_Still working when this was copied_");
  });

  it("keeps an open code block out of the next turn", () => {
    expect(closeFence("a\n```ts\nx")).toBe("a\n```ts\nx\n```");
    expect(closeFence("````\n```\nx")).toBe("````\n```\nx\n````");
    expect(closeFence("```\nx\n```")).toBe("```\nx\n```");
    expect(closeFence("```\nx\n~~~\n```js")).toBe("```\nx\n~~~\n```js\n```");
    expect(closeFence("``` not `a` fence")).toBe("``` not `a` fence");
  });
});

describe("markdownFileName", () => {
  it("leaves out what file systems refuse", () => {
    expect(markdownFileName('Fix a/b: "why?"')).toBe("Fix a-b- -why.md");
    expect(markdownFileName("../..")).toBe("thread.md");
    expect(markdownFileName("x".repeat(200))).toHaveLength(83);
  });
});
