import { describe, expect, it } from "vitest";

import {
  discordPath,
  discordUrl,
  slackUrl,
} from "../../../../tests/fixtures/webhooks";
import { parseWebhookUrl } from "./webhook-url";

describe("parseWebhookUrl", () => {
  it("accepts Slack's and Discord's incoming webhooks", () => {
    const slack = slackUrl();
    const discord = discordUrl();
    expect(parseWebhookUrl(` ${slack}\n`)).toEqual({
      service: "slack",
      url: slack,
    });
    expect(parseWebhookUrl(discord)).toEqual({
      service: "discord",
      url: discord,
    });
  });

  it("brings Discord's other addresses down to one", () => {
    const path = discordPath();
    for (const start of [
      "https://discordapp.com/api/",
      "https://ptb.discord.com/api/",
      "https://canary.discord.com/api/v10/",
    ]) {
      expect(parseWebhookUrl(start + path)?.url).toBe(
        `https://discord.com/api/${path}`,
      );
    }
  });

  it("refuses everything else", () => {
    const slack = slackUrl();
    const discord = discordUrl();
    const refused = [
      "",
      "not a url",
      slack.replace("https:", "http:"),
      slack.replace("hooks.slack.com", "hooks.slack.com.evil.test"),
      slack.replace("hooks.slack.com", "hooks.slack.com:8443"),
      slack.replace("hooks.slack.com", "me@hooks.slack.com"),
      slack.replace("hooks.slack.com", "hooks.slack.com."),
      slack.replace("hooks.slack.com", "169.254.169.254"),
      slack.replace("hooks.slack.com", "evil.test/hooks.slack.com"),
      slack.replace("/services/", "/triggers/"),
      `${slack}/../../../x`,
      `${slack}?next=1`,
      `${slack}#x`,
      discord.replace("discord.com", "evil.discord.com"),
      `${discord}/slack`,
      `${discord}/messages/1`,
      `${discord}?thread_id=1`,
      discord.replace("/webhooks/", "/channels/"),
      "x".repeat(2000),
    ];
    for (const value of refused) expect(parseWebhookUrl(value)).toBeNull();
  });
});
