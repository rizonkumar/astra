import { describe, expect, it } from "vitest";

import { describeSecrets } from "./sync-function";

describe("describeSecrets", () => {
  it("says nothing when no file was left out", () => {
    expect(describeSecrets([])).toBeUndefined();
  });

  it("names a file that was left out", () => {
    expect(describeSecrets([".env"])).toMatch(/^\.env can hold secrets/);
  });

  it("counts the files it has no room to name", () => {
    const paths = Array.from({ length: 40 }, (_, i) => `app${i}/.env`);
    const note = describeSecrets(paths)!;
    expect(note).toMatch(/ and \d+ more can hold secrets/);
    expect(note).not.toContain("app39/.env");
  });
});
