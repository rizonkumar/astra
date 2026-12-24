import { afterEach, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";
import { requestPullPicker, takePullPickerRequest } from "./use-pull-picker";

const project = (name: string) => name as Id<"projects">;

afterEach(() => vi.useRealTimers());

it("answers a request once, for its own project only", () => {
  requestPullPicker(project("a"));
  expect(takePullPickerRequest(project("b"))).toBe(false);
  expect(takePullPickerRequest(project("a"))).toBe(true);
  expect(takePullPickerRequest(project("a"))).toBe(false);
});

it("forgets one that nobody answered in time", () => {
  vi.useFakeTimers();
  requestPullPicker(project("a"));
  vi.advanceTimersByTime(60_000);
  expect(takePullPickerRequest(project("a"))).toBe(false);
});
