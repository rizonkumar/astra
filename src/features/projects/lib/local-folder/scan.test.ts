import { describe, expect, it } from "vitest";

import { firstIgnoredSegment } from "./scan";

describe("firstIgnoredSegment", () => {
  const none = () => false;

  it("finds an always-ignored folder at any depth", () => {
    expect(firstIgnoredSegment(["src", "node_modules", "x.js"], none)).toBe(1);
    expect(firstIgnoredSegment(["dist", "a.js"], none)).toBe(0);
  });

  it("asks the gitignore matcher, treating inner segments as folders", () => {
    const calls: [string, boolean][] = [];
    const matcher = (path: string, isDir: boolean) => {
      calls.push([path, isDir]);
      return path === "logs";
    };
    expect(firstIgnoredSegment(["logs", "a.log"], matcher)).toBe(0);
    expect(calls[0]).toEqual(["logs", true]);
  });

  it("returns -1 when nothing is ignored", () => {
    expect(firstIgnoredSegment(["src", "a.ts"], none)).toBe(-1);
  });
});
