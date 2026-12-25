import { expect, it, vi } from "vitest";

import { encryptSecret } from "@/lib/crypto";

import { discordUrl } from "../../../../tests/fixtures/webhooks";
import { getChatWebhookSecrets } from "./chat-webhooks";

const saved = vi.hoisted(() => ({ webhooks: [] as unknown[] }));
vi.mock("@/lib/convex-server", () => ({
  convex: { query: async () => saved.webhooks },
  getInternalKey: () => "key",
}));

it("still finds the readable addresses when another can't be read", async () => {
  vi.stubEnv("FLINT_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  const url = discordUrl();
  saved.webhooks = [
    { service: "slack", encryptedUrl: "from-an-older-key" },
    { service: "discord", encryptedUrl: encryptSecret(url) },
  ];
  expect(await getChatWebhookSecrets("user")).toEqual([
    url,
    url.slice(url.lastIndexOf("/") + 1),
  ]);
});
