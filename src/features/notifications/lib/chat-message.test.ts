import { describe, expect, it } from "vitest";

import { chatPayload } from "./chat-message";

const message = {
  status: "Finished",
  title: "Fix the login page",
  projectName: "shop",
  link: "https://flint.test/agent/p1?thread=t1",
};
const json = (value: unknown) => JSON.stringify(value);

describe("a message to Slack", () => {
  it("has what happened, the title, the project and the link", () => {
    const payload = chatPayload("slack", message);
    expect(payload).toMatchObject({
      text: "Finished: Fix the login page (shop)",
      mrkdwn: false,
      unfurl_links: false,
      blocks: [
        {
          type: "rich_text",
          elements: [
            {
              elements: [
                { text: "Finished", style: { bold: true } },
                { text: ": Fix the login page" },
                { text: "\n" },
                { text: "shop" },
                { text: " · " },
                { type: "link", url: message.link },
              ],
            },
          ],
        },
      ],
    });
  });

  it("can't mention anyone or hold markup", () => {
    const text = json(
      chatPayload("slack", {
        ...message,
        title: "<!channel> <@U1> @here <https://evil.test|ok> & *b*",
        projectName: "<!everyone> @channel",
      }),
    );
    expect(text).not.toMatch(/<[!@#]/);
    expect(text).not.toMatch(/@(?:here|channel)/);
    const { text: fallback } = chatPayload("slack", {
      ...message,
      title: "a <https://evil.test|ok> & b",
    }) as { text: string };
    expect(fallback).toContain("a &lt;https://evil.test|ok&gt; &amp; b");
  });
});

describe("a message to Discord", () => {
  it("has the same, and pings nobody", () => {
    expect(chatPayload("discord", message)).toEqual({
      content:
        "**Finished:** Fix the login page\nshop · [Open the thread](<https://flint.test/agent/p1?thread=t1>)",
      allowed_mentions: { parse: [] },
      flags: 4,
    });
  });

  it("shows markdown, mentions and links in a title as typed", () => {
    const { content } = chatPayload("discord", {
      status: "Finished",
      title: "**x** [a](https://evil.test) @everyone <@1> `c` ||s|| _i_ \\",
    }) as { content: string };
    expect(content).not.toContain("@everyone");
    expect(content).not.toMatch(/<@/);
    // Every special character has its own backslash.
    const title = content.slice("**Finished:** ".length);
    expect(title.replace(/\\[^A-Za-z0-9\s]/g, "")).not.toMatch(
      /[\\`*_~|<>[\]():@]/,
    );
  });
});

it("keeps names short, on one line and free of tricks", () => {
  for (const service of ["slack", "discord"] as const) {
    const text = json(
      chatPayload(service, {
        ...message,
        title: `one\ntwo\u202e\u200b ${"😀".repeat(200)}`,
      }),
    );
    expect(text).toContain("one two 😀");
    expect(text).toContain("😀…");
    expect(text).not.toMatch(/[\u202e\u200b\ufffd]/);
    expect(text.length).toBeLessThan(1200);
  }
});

it("does without a link or project", () => {
  expect(
    chatPayload("discord", { status: "Test", title: "Hello" }),
  ).toMatchObject({ content: "**Test:** Hello" });
  expect(
    json(chatPayload("slack", { status: "Test", title: "Hello" })),
  ).not.toContain('link"');
});
