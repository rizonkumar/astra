import { randomBytes } from "node:crypto";

/** Addresses of the right shape, made up anew for each run. */
export const slackUrl = () => {
  const part = () => randomBytes(5).toString("hex").toUpperCase();
  const token = randomBytes(12).toString("hex");
  return `https://hooks.slack.com/${["services", `T${part()}`, `B${part()}`, token].join("/")}`;
};

export const discordPath = () =>
  [
    "webhooks",
    String(10n ** 17n + BigInt(randomBytes(4).readUInt32BE())),
    randomBytes(34).toString("hex"),
  ].join("/");

export const discordUrl = () => `https://discord.com/api/${discordPath()}`;
