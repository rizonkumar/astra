import { describe, expect, it } from "vitest";

import {
  namedVersion,
  rangeError,
  rangeTakes,
  sortVersions,
  updateFor,
  versionChoices,
} from "./versions";

describe("npm versions", () => {
  it.each([
    ["^18.2.0", "19.1.0", "^19.1.0"],
    ["^18.2.0", "18.3.1", "^18.3.1"],
    ["~1.2.3", "1.2.4", "~1.2.4"],
    ["1.2.3", "1.10.0", "1.10.0"],
    ["^4", "5.1.2", "^5"],
    ["^4", "4.9.9", null],
    ["4.x", "5.0.0", "5"],
    ["^1.2", "1.3.0", "^1.3"],
    ["^2.0.0-beta.1", "2.0.0", "^2.0.0"],
    ["^2.0.0-beta.1", "1.9.0", null],
    ["^1.0.0", "1.0.0", null],
    [">=1.0.0 <2", "3.0.0", null],
    ["*", "3.0.0", null],
    ["latest", "3.0.0", null],
    ["workspace:^1.0.0", "3.0.0", null],
    ["npm:other@^1.0.0", "3.0.0", null],
    ["github:a/b", "3.0.0", null],
  ])("offers for %s with %s out: %s", (range, latest, expected) => {
    expect(updateFor(range, latest)).toBe(expected);
  });

  it.each([
    ["^1.2.3", "1.9.0", true],
    ["^1.2.3", "2.0.0", false],
    ["^0.2.3", "0.3.0", false],
    ["^0.0.3", "0.0.4", false],
    ["~1.2.3", "1.3.0", false],
    ["1.2", "1.2.9", true],
    ["1.2.3", "1.2.4", false],
    ["^1.0.0", "1.1.0-beta.1", false],
    ["^1.1.0-beta.1", "1.1.0-beta.10", true],
    [">1 || 2", "2.0.0", null],
  ])("%s takes %s: %s", (range, version, expected) => {
    expect(rangeTakes(range, version)).toBe(expected);
  });

  it("orders versions by number, releases after their pre-releases", () => {
    expect(
      sortVersions([
        "1.9.0",
        "1.10.0",
        "nope",
        "2.0.0-rc.2",
        "2.0.0-rc.10",
        "2.0.0",
      ]),
    ).toEqual(["2.0.0", "2.0.0-rc.10", "2.0.0-rc.2", "1.10.0", "1.9.0"]);
  });

  it("offers the latest and the newest named versions", () => {
    expect(
      versionChoices(
        {
          old: "1.4.0",
          canary: "3.0.0-canary.2",
          next: "3.0.0-beta.1",
          latest: "2.1.0",
          stable: "2.1.0",
        },
        3,
      ),
    ).toEqual([
      { version: "2.1.0", tag: "latest" },
      { version: "3.0.0-canary.2", tag: "canary" },
      { version: "3.0.0-beta.1", tag: "next" },
    ]);
  });

  it("refuses what can't be a version, and knows which one must exist", () => {
    expect(rangeError(" ")).toContain("Give it a version");
    expect(rangeError('1"')).toContain("isn't a version");
    expect(rangeError(">=1 <2 || next")).toBeNull();
    expect(namedVersion("^1.2.3-rc.1")).toBe("1.2.3-rc.1");
    expect(namedVersion("^1.2")).toBeNull();
    expect(namedVersion("github:a/b")).toBeNull();
  });
});
