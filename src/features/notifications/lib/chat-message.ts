import type { ChatService } from "../../../../convex/lib/chatWebhooks";

/** All a message to Slack or Discord says. */
export interface ChatMessage {
  /** What happened, in Flint's own words. */
  status: string;
  title: string;
  projectName?: string;
  /** Unset when the server doesn't know its public address. */
  link?: string;
}

const MAX_TITLE_CHARS = 80;
const MAX_PROJECT_CHARS = 60;
const LINK_TEXT = "Open the thread";

/** Line breaks, control characters and marks that reverse or hide text. */
const UNPRINTABLE =
  /[\p{Cc}\p{Zl}\p{Zp}\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/gu;

/**
 * A name people chose, on one line and short. An invisible character after
 * "@" and before a mention's "!", "@" or "#" keeps it from pinging anyone,
 * on top of what each service is told below.
 */
const plainName = (text: string, max: number) => {
  const line = text.replace(UNPRINTABLE, " ").replace(/\s+/g, " ").trim();
  const chars = [...line];
  const short =
    chars.length > max
      ? `${chars
          .slice(0, max - 1)
          .join("")
          .trimEnd()}…`
      : line;
  return short.replace(/@(?=\S)|<(?=[!@#&])/g, "$&\u2060");
};

const escapeSlack = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Also "/" and ":", so an address in a title isn't made a link. */
const escapeDiscord = (text: string) =>
  text.replace(/[\\`*_~|<>[\](){}#:@/+-]/g, "\\$&");

/** Rich text is shown as it is: Slack looks for no markup or mentions in it. */
const slackPayload = ({ status, title, projectName, link }: ChatMessage) => {
  const details = [
    projectName && { type: "text", text: projectName },
    link && { type: "link", url: link, text: LINK_TEXT },
  ].filter((part) => part !== undefined && part !== "");
  return {
    // For notifications and screen readers, which don't read the blocks.
    text: escapeSlack(
      `${status}: ${title}${projectName ? ` (${projectName})` : ""}`,
    ),
    mrkdwn: false,
    unfurl_links: false,
    unfurl_media: false,
    blocks: [
      {
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [
              { type: "text", text: status, style: { bold: true } },
              { type: "text", text: `: ${title}` },
              ...details.flatMap((part, index) => [
                { type: "text", text: index === 0 ? "\n" : " · " },
                part,
              ]),
            ],
          },
        ],
      },
    ],
  };
};

const SUPPRESS_EMBEDS = 1 << 2;

const discordPayload = ({ status, title, projectName, link }: ChatMessage) => {
  const details = [
    projectName && escapeDiscord(projectName),
    link && `[${LINK_TEXT}](<${link}>)`,
  ].filter(Boolean);
  return {
    content: [`**${status}:** ${escapeDiscord(title)}`, details.join(" · ")]
      .filter(Boolean)
      .join("\n"),
    allowed_mentions: { parse: [] },
    flags: SUPPRESS_EMBEDS,
  };
};

/** The body a service's webhook expects. */
export const chatPayload = (service: ChatService, message: ChatMessage) => {
  const safe = {
    ...message,
    title: plainName(message.title, MAX_TITLE_CHARS),
    projectName:
      message.projectName && plainName(message.projectName, MAX_PROJECT_CHARS),
  };
  return service === "slack" ? slackPayload(safe) : discordPayload(safe);
};
