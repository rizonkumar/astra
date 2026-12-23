import { describe, expect, it } from "vitest";

import { findFigmaLinks, parseFigmaLink, toNodeId } from "./figma-url";

const KEY = "AbCdEfGhIjKlMnOpQrSt12";
const BRANCH = "ZyXwVuTsRqPoNmLkJiHg34";
const url = (path: string) => `https://www.figma.com/${path}`;

describe("parseFigmaLink", () => {
  it.each([
    url(`design/${KEY}/My-file?node-id=12-34&t=abc`),
    url(`file/${KEY}/My-file?node-id=12%3A34`),
    url(`proto/${KEY}/My-file?node-id=12-34&scaling=min-zoom`),
    `figma.com/design/${KEY}?node-id=12:34`,
    `  https://figma.com/design/${KEY}/x?m=dev&node-id=12-34#frag  `,
  ])("reads %s", (link) => {
    expect(parseFigmaLink(link)).toEqual({
      ok: true,
      link: { fileKey: KEY, nodeId: "12:34" },
    });
  });

  it("reads a branch by its own key", () => {
    expect(
      parseFigmaLink(url(`design/${KEY}/branch/${BRANCH}/x?node-id=1-2`)),
    ).toEqual({ ok: true, link: { fileKey: BRANCH, nodeId: "1:2" } });
  });

  it.each([
    [url(`design/${KEY}/x`), /whole file/],
    [url(`design/${KEY}/x?node-id=0-1`), /whole page/],
    [url(`design/${KEY}/x?node-id=nope`), /doesn't name a frame/],
    [url(`board/${KEY}/x?node-id=1-2`), /FigJam/],
    [url(`slides/${KEY}/x?node-id=1-2`), /Slides/],
    [url(`make/${KEY}/x?node-id=1-2`), /Make/],
    [url("pricing"), /Paste a link/],
    [`https://figma.com.evil.test/design/${KEY}?node-id=1-2`, /Paste a link/],
    [`https://evil.test/figma.com/design/${KEY}?node-id=1-2`, /Paste a link/],
    [`https://figma.com@evil.test/design/${KEY}?node-id=1-2`, /Paste a link/],
    [url("design/../../v1/me?node-id=1-2"), /Paste a link/],
    ["", /Paste a link/],
  ])("says why %s can't be used", (link, reason) => {
    const parsed = parseFigmaLink(link);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toMatch(reason);
  });
});

describe("toNodeId", () => {
  it("reads layers inside instances and refuses lists", () => {
    expect(toNodeId("I1-2;3-4")).toBe("I1:2;3:4");
    expect(toNodeId("1-2,3-4")).toBeNull();
    expect(toNodeId(null)).toBeNull();
  });
});

describe("findFigmaLinks", () => {
  it("finds links to files once, without the punctuation around them", () => {
    const link = url(`design/${KEY}/x?node-id=1-2`);
    expect(
      findFigmaLinks(`Build (${link}). Again: ${link}, see ${url("pricing")}`),
    ).toEqual([link]);
  });
});
