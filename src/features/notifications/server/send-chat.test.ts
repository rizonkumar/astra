import { beforeEach, describe, expect, it, vi } from "vitest";

import { discordUrl, slackUrl } from "../../../../tests/fixtures/webhooks";
import { sendChatMessage } from "./send-chat";

vi.mock("@sentry/nextjs", () => ({
  suppressTracing: (run: () => unknown) => run(),
}));

const message = { status: "Finished", title: "Fix it" };
const answer = (status: number, body = "", headers = {}) =>
  vi.fn<typeof fetch>(async () => new Response(body, { status, headers }));
const refuse = (code: string) =>
  vi.fn<typeof fetch>(async () => {
    throw Object.assign(new Error("boom"), { code });
  });

const logs = [vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
beforeEach(() => logs.forEach((log) => log.mockClear()));

describe("sendChatMessage", () => {
  it("posts to the webhook, and asks Discord to confirm", async () => {
    const slack = slackUrl();
    const discord = discordUrl();
    const post = answer(200, "ok");
    expect(await sendChatMessage(slack, message, post)).toEqual({
      kind: "sent",
    });
    await sendChatMessage(discord, message, post);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      slack,
      `${discord}?wait=true`,
    ]);
    expect(post.mock.calls[0][1]).toMatchObject({
      method: "POST",
      redirect: "error",
    });
  });

  it("never posts anywhere else", async () => {
    const post = answer(200);
    for (const url of ["http://127.0.0.1/", "https://evil.test/services/a"]) {
      expect(await sendChatMessage(url, message, post)).toMatchObject({
        kind: "failed",
      });
    }
    expect(post).not.toHaveBeenCalled();
  });

  it("waits as long as a 429 asks", async () => {
    expect(
      await sendChatMessage(
        slackUrl(),
        message,
        answer(429, "", { "retry-after": "30" }),
      ),
    ).toMatchObject({ kind: "retry", waitMs: 30_000 });
    expect(
      await sendChatMessage(
        discordUrl(),
        message,
        answer(429, '{"retry_after": 64.57}', { "retry-after": "65" }),
      ),
    ).toMatchObject({ kind: "retry", waitMs: 65_000 });
    expect(
      await sendChatMessage(discordUrl(), message, answer(429, "busy")),
    ).toMatchObject({ kind: "retry", waitMs: 30_000 });
  });

  it("sees that a webhook is gone", async () => {
    for (const [url, post] of [
      [slackUrl(), answer(404, "no_service")],
      [slackUrl(), answer(410, "channel_is_archived")],
      [slackUrl(), answer(403, "invalid_token")],
      [discordUrl(), answer(404, "{}")],
      [discordUrl(), answer(401, "{}")],
    ] as const) {
      expect(await sendChatMessage(url, message, post)).toMatchObject({
        kind: "gone",
      });
    }
  });

  it("tries again only what can't have arrived", async () => {
    const kindOf = async (post: typeof fetch) =>
      (await sendChatMessage(slackUrl(), message, post)).kind;
    expect(await kindOf(answer(503))).toBe("retry");
    expect(await kindOf(refuse("ENOTFOUND"))).toBe("retry");
    expect(await kindOf(refuse("ECONNRESET"))).toBe("failed");
    expect(await kindOf(refuse("ABORT_ERR"))).toBe("failed");
    expect(await kindOf(answer(400, "invalid_payload"))).toBe("failed");
    expect(await kindOf(answer(403, "action_prohibited"))).toBe("failed");
  });

  it("keeps the address and the answer out of errors and logs", async () => {
    const url = slackUrl();
    const post = vi.fn<typeof fetch>(async () => {
      throw new Error(`failed: ${url}`);
    });
    const results = [
      await sendChatMessage(url, message, post),
      await sendChatMessage(url, message, answer(400, `bad ${url}`)),
    ];
    expect(JSON.stringify(results)).not.toContain(url.slice(-8));
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});
