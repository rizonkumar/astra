import { beforeEach, describe, expect, it } from "vitest";

import { diffVersion } from "@/lib/review";

import { useViewedFilesStore } from "./use-viewed-files";

const { getState, setState } = useViewedFilesStore;
const toggle = (review: string, key: string, version: string) =>
  getState().toggle(review, { key, version });

beforeEach(() => setState({ reviews: {} }));

describe("viewed files", () => {
  it("marks a file and takes the mark off again", () => {
    toggle("thread", "a.ts", "1");
    expect(getState().reviews).toEqual({ thread: { "a.ts": "1" } });
    toggle("thread", "a.ts", "1");
    expect(getState().reviews).toEqual({});
  });

  it("marks the new version of a file that changed since", () => {
    toggle("thread", "a.ts", "1");
    toggle("thread", "a.ts", "2");
    expect(getState().reviews.thread).toEqual({ "a.ts": "2" });
  });

  it("keeps the newest reviews only", () => {
    for (let index = 0; index < 60; index++) {
      toggle(`thread ${index}`, "a.ts", "1");
    }
    const kept = Object.keys(getState().reviews);
    expect(kept).toHaveLength(50);
    expect(kept.at(-1)).toBe("thread 59");
  });
});

describe("diffVersion", () => {
  it("changes with either side of the diff", () => {
    const version = diffVersion("a", "b");
    expect(diffVersion("a", "b")).toBe(version);
    expect(diffVersion("a", "c")).not.toBe(version);
    expect(diffVersion("c", "b")).not.toBe(version);
  });

  it("tells an empty file from no file, and one image from another", () => {
    expect(diffVersion("a", "")).not.toBe(diffVersion("a", null));
    expect(diffVersion("", "", "one")).not.toBe(diffVersion("", "", "two"));
  });
});
