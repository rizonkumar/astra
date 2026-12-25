import { expect, it, vi } from "vitest";

import { encryptSecret } from "@/lib/crypto";

import { POST } from "./route";

const TOKEN = "made-up-plain-value";
const convex = vi.hoisted(() => ({ query: vi.fn(), mutation: vi.fn() }));
vi.mock("@/lib/convex-server", () => ({
  convex,
  getInternalKey: () => "key",
}));
vi.mock("@/lib/api/rate-limit", () => ({
  sharedRateLimiter: () => async () => undefined,
}));
vi.mock("@/lib/api/route", async (original) => ({
  ...(await original<object>()),
  handleRoute: (_name: string, handler: unknown) => handler,
  requireUserId: async () => "user",
}));
vi.mock("@ai-sdk/mcp", () => ({
  createMCPClient: async () => ({
    listTools: async () => {
      throw new Error(`Unknown key ${TOKEN}`);
    },
    close: async () => undefined,
  }),
}));

it("keeps a header's value out of the error it shows and saves", async () => {
  vi.stubEnv("FLINT_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  convex.query.mockResolvedValue({
    _id: "server",
    url: "http://localhost:9/mcp",
    transport: "http",
    encryptedHeaders: encryptSecret(JSON.stringify({ "X-Key": TOKEN })),
  });
  const response = await POST(
    new Request("http://localhost/api/settings/mcp/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId: "server" }),
    }),
  );
  const { error } = (await response.json()) as { error: string };
  expect(error).toContain("Unknown key");
  expect(error).not.toContain(TOKEN);
  expect(JSON.stringify(convex.mutation.mock.calls)).not.toContain(TOKEN);
});
