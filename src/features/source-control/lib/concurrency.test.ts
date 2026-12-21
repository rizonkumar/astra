import { describe, expect, it } from "vitest";

import { mapWithLimit } from "./concurrency";

describe("mapWithLimit", () => {
  it("keeps results in order and never exceeds the limit", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapWithLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return n * 2;
    });
    expect(result).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("handles an empty list", async () => {
    expect(await mapWithLimit([], 3, async (n: number) => n)).toEqual([]);
  });

  it("rejects when one run fails", async () => {
    await expect(
      mapWithLimit([1, 2], 2, async (n) => {
        if (n === 2) throw new Error("boom");
        return n;
      }),
    ).rejects.toThrow("boom");
  });
});
