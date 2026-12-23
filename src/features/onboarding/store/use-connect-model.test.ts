import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AvailableModelsResponse, ProviderId } from "@/lib/ai/model-ref";

const models = vi.hoisted(() => ({
  getAvailableModels: vi.fn(),
  refreshAvailableModels: vi.fn(),
}));
vi.mock("@/features/settings/hooks/use-available-models", () => models);

const { ensureModel, finishConnecting, NoModelError, useConnectModel } =
  await import("./use-connect-model");

const withKeys = (...ids: ProviderId[]) =>
  ({
    defaults: { chat: "google:gemini-3.8-flash", completion: "" },
    providers: ids.map((id) => ({ id, available: true })),
  }) as unknown as AvailableModelsResponse;

const GEMINI = "google:gemini-3.8-flash";

beforeEach(() => models.getAvailableModels.mockReturnValue(null));
afterEach(() => vi.resetAllMocks());

describe("ensureModel", () => {
  it("goes on at once when the key is known", async () => {
    models.getAvailableModels.mockReturnValue(withKeys("google"));
    expect(await ensureModel(GEMINI)).toBe(GEMINI);
    expect(models.refreshAvailableModels).not.toHaveBeenCalled();
  });

  it("looks again before it asks, for a key added in another tab", async () => {
    models.getAvailableModels.mockReturnValue(withKeys());
    models.refreshAvailableModels.mockResolvedValue(withKeys("google"));
    expect(await ensureModel(GEMINI)).toBe(GEMINI);
    expect(useConnectModel.getState().isOpen).toBe(false);
  });

  it("leaves Ollama, and being offline, to the run itself", async () => {
    models.getAvailableModels.mockReturnValue(withKeys());
    expect(await ensureModel("ollama:qwen3")).toBe("ollama:qwen3");
    models.refreshAvailableModels.mockResolvedValue(null);
    expect(await ensureModel(GEMINI)).toBe(GEMINI);
  });

  it("asks for a key and goes on with the model it connected", async () => {
    models.refreshAvailableModels.mockResolvedValue(withKeys());
    const waiting = ensureModel(undefined);
    await vi.waitFor(() =>
      expect(useConnectModel.getState().isOpen).toBe(true),
    );
    finishConnecting("groq:openai/gpt-oss-120b");
    expect(await waiting).toBe("groq:openai/gpt-oss-120b");
    expect(useConnectModel.getState().isOpen).toBe(false);
  });

  it("stops the run when the dialog is closed", async () => {
    models.refreshAvailableModels.mockResolvedValue(withKeys());
    const waiting = ensureModel(GEMINI);
    await vi.waitFor(() =>
      expect(useConnectModel.getState().isOpen).toBe(true),
    );
    finishConnecting(null);
    await expect(waiting).rejects.toBeInstanceOf(NoModelError);
  });
});
