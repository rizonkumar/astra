import { beforeEach, describe, expect, it, vi } from "vitest";

const mutation = vi.fn();
const loadServerAiSettings = vi.fn();
vi.mock("@/lib/convex-server", () => ({ convex: { mutation } }));
vi.mock("@/lib/ai", () => ({ loadServerAiSettings }));

const { reviewCommand, skipCommand } = await import("./interactive-tools");

const ctx = {
  internalKey: "key",
  projectId: "p1" as never,
  messageId: "m1" as never,
  runId: "r1",
  userId: "user_1",
  mode: "agent" as const,
};
const review = (command: string) => reviewCommand({ command }, ctx, "user");

beforeEach(() => {
  mutation.mockReset().mockResolvedValue(true);
  loadServerAiSettings.mockReset().mockResolvedValue(null);
});

describe("reviewCommand", () => {
  it("runs without asking on Auto, the default", async () => {
    expect(await review("npm install")).toBe("run");
    expect(mutation).not.toHaveBeenCalled();
  });

  it("asks for every command on Always ask", async () => {
    loadServerAiSettings.mockResolvedValue({ commandApproval: "ask" });
    expect(await review("npm test")).toBe("wait");
    expect(mutation.mock.calls[0][1]).toMatchObject({
      kind: "command",
      args: "npm test",
    });
  });

  it("asks only for commands off the allow list", async () => {
    loadServerAiSettings.mockResolvedValue({
      commandApproval: "allowlist",
      allowedCommands: ["npm test"],
    });
    expect(await review("npm test")).toBe("run");
    expect(mutation).not.toHaveBeenCalled();
    expect(await review("npm test && npm install x")).toBe("wait");
  });

  it("never runs a command nobody could approve", async () => {
    loadServerAiSettings.mockResolvedValue({ commandApproval: "ask" });
    mutation.mockResolvedValue(false);
    expect(await review("npm test")).toBe("stopped");
    loadServerAiSettings.mockRejectedValue(new Error("offline"));
    await expect(review("npm test")).rejects.toThrow("offline");
  });

  it("doesn't ask about a command that is refused anyway", async () => {
    loadServerAiSettings.mockResolvedValue({ commandApproval: "ask" });
    expect(await review("npm run dev")).toBe("run");
    expect(mutation).not.toHaveBeenCalled();
  });
});

it("tells the model not to work around a denied command", async () => {
  expect(await skipCommand({ command: "npm ci" }, ctx, "denied")).toMatch(
    /denied running "npm ci"/,
  );
  expect(mutation.mock.calls[0][1].activity.summary).toBe("Skipped npm ci");
});
