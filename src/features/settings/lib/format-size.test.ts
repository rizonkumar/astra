import { expect, it } from "vitest";

import { formatSize } from "./format-size";

const MB = 1024 * 1024;

it.each([
  [0, "0 MB"],
  [1, "0.1 MB"],
  [2.44 * MB, "2.4 MB"],
  [34.6 * MB, "35 MB"],
  [500 * MB, "500 MB"],
  [1536 * MB, "1.5 GB"],
])("%d bytes is %s", (bytes, text) => {
  expect(formatSize(bytes)).toBe(text);
});
