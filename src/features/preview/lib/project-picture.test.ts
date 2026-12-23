import { describe, expect, it } from "vitest";

import { PICTURE_GAP_MS } from "../../../../convex/lib/pictureLimits";
import { isBlank, pictureDelay, QUIET_MS, showsError } from "./project-picture";

const page = (fields: { broken?: boolean; text?: string }) => ({
  image: null,
  broken: false,
  title: "",
  text: "",
  errors: [],
  controls: [],
  steps: [],
  ...fields,
});

/** 100 × 100 white pixels, the first `dark` of the last rows black. */
const pixels = (dark: number, background = 255) => {
  const data = new Uint8ClampedArray(100 * 100 * 4).fill(background);
  data.fill(0, data.length - dark * 4);
  return data;
};

describe("which pages get a picture", () => {
  it("leaves out blank ones, also with a little noise", () => {
    expect(isBlank(pixels(0))).toBe(true);
    expect(isBlank(pixels(5))).toBe(true);
    const noisy = pixels(0).map((value, index) => value - (index % 9));
    expect(isBlank(noisy)).toBe(true);
    expect(isBlank(pixels(200))).toBe(false);
  });

  it("leaves out error pages, but not pages about errors", () => {
    expect(showsError(page({ broken: true }))).toBe(true);
    for (const text of [
      "Cannot GET /",
      "Internal Server Error",
      "404\nThis page could not be found.",
      "Application error: a client-side exception has occurred",
    ]) {
      expect(showsError(page({ text }))).toBe(true);
    }
    expect(showsError(page({ text: "Error tracker\n404 issues" }))).toBe(false);
    expect(showsError(page({ text: "404 issues open" }))).toBe(false);
  });
});

describe("when the next picture is taken", () => {
  it("waits for quiet, and for the last one to be old enough", () => {
    const now = 10 * PICTURE_GAP_MS;
    expect(pictureDelay(0, now)).toBe(QUIET_MS);
    expect(pictureDelay(now - 60_000, now)).toBe(PICTURE_GAP_MS - 60_000);
    // The server's clock is ahead.
    expect(pictureDelay(now + 60 * 60_000, now)).toBe(PICTURE_GAP_MS);
  });
});
