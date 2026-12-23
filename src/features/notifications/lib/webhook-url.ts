import type { ChatService } from "../../../../convex/lib/chatWebhooks";

const MAX_LENGTH = 500;
const DISCORD_HOSTS = [
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
];
const SLACK_PATH =
  /^\/services\/(T[A-Z0-9]{2,20})\/(B[A-Z0-9]{2,20})\/([A-Za-z0-9]{8,64})$/;
const DISCORD_PATH =
  /^\/api(?:\/v\d{1,2})?\/webhooks\/(\d{15,22})\/([A-Za-z0-9_-]{20,120})\/?$/;

/**
 * The incoming webhook an address is, or null. Flint's server posts to it, so
 * only Slack's and Discord's own are accepted, and the address is built again
 * from its checked parts: nothing else a user typed reaches a request.
 */
export const parseWebhookUrl = (
  value: string,
): { service: ChatService; url: string } | null => {
  const text = value.trim();
  if (text.length > MAX_LENGTH || !URL.canParse(text)) return null;
  const url = new URL(text);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  if (url.hostname === "hooks.slack.com") {
    const parts = SLACK_PATH.exec(url.pathname);
    return (
      parts && {
        service: "slack",
        url: `https://hooks.slack.com/services/${parts[1]}/${parts[2]}/${parts[3]}`,
      }
    );
  }
  if (DISCORD_HOSTS.includes(url.hostname)) {
    const parts = DISCORD_PATH.exec(url.pathname);
    return (
      parts && {
        service: "discord",
        url: `https://discord.com/api/webhooks/${parts[1]}/${parts[2]}`,
      }
    );
  }
  return null;
};
