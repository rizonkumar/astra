import { describe, expect, it, vi } from "vitest";

import { lazyModule } from "./lazy-module";

describe("lazyModule", () => {
  it("loads once for everyone who asks", async () => {
    const load = vi.fn(async () => "dialog");
    const dialog = lazyModule(load);
    expect(dialog.loaded()).toBeNull();
    const both = await Promise.all([dialog.load(), dialog.load()]);
    expect(both).toEqual(["dialog", "dialog"]);
    await dialog.load();
    expect(load).toHaveBeenCalledTimes(1);
    expect(dialog.loaded()).toBe("dialog");
  });

  it("tries again after a failure", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("dialog");
    const dialog = lazyModule(load);
    await expect(dialog.load()).rejects.toThrow("offline");
    expect(dialog.loaded()).toBeNull();
    await expect(dialog.load()).resolves.toBe("dialog");
  });
});
