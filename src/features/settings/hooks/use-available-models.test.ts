import { afterEach, expect, it, vi } from "vitest";

import {
  getAvailableModels,
  refreshAfterChange,
  refreshAvailableModels,
} from "./use-available-models";

afterEach(() => vi.unstubAllGlobals());

it("asks again after a change when an earlier request is still going", async () => {
  let saved = "before";
  const answers: (() => void)[] = [];
  vi.stubGlobal("fetch", () => {
    const seen = saved;
    return new Promise((resolve) =>
      answers.push(() => resolve(Response.json({ seen }))),
    );
  });

  // Settings opens and starts a slow check; a key is saved meanwhile.
  const first = refreshAvailableModels();
  saved = "after";
  const second = refreshAfterChange();
  answers.shift()?.();
  await first;
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers.shift()?.();
  await second;
  expect(getAvailableModels()).toEqual({ seen: "after" });
});
