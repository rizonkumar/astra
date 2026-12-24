import { afterEach, describe, expect, it, vi } from "vitest";

import { opensByDefault, viewKindOf } from "./kinds";
import { readStart } from "./read-start";
import { svgImageUrl, svgSize } from "./svg";
import { clampZoom, fitZoom, stepZoom, zoomLabel } from "./zoom";

describe("kinds", () => {
  it("knows what a file can be shown as", () => {
    expect(viewKindOf("README.md")).toBe("markdown");
    expect(viewKindOf("logo.SVG")).toBe("svg");
    expect(viewKindOf("data.tsv")).toBe("table");
    expect(viewKindOf("tsconfig.json")).toBe("json");
    expect(viewKindOf("json.ts")).toBeNull();
    expect(viewKindOf("svg.ts")).toBeNull();
    expect(opensByDefault("markdown")).toBe(false);
    expect(opensByDefault("json")).toBe(false);
    expect(opensByDefault("svg")).toBe(true);
  });
});

describe("svgSize", () => {
  it("reads the size the drawing asks for", () => {
    expect(svgSize('<svg width="24" height="1in">')).toEqual({
      width: 24,
      height: 96,
    });
    expect(svgSize("<svg viewBox='0 0 40,20' width='100%'>")).toEqual({
      width: 40,
      height: 20,
    });
    expect(svgSize('<svg viewBox="0 0 40 20" width="80">')).toEqual({
      width: 80,
      height: 40,
    });
  });

  it("looks only at the root tag", () => {
    const text =
      '<?xml version="1.0"?><!-- <svg width="1" height="1"> -->' +
      '<svg stroke-width="3" data-x="a>b" viewBox="0 0 8 8"><rect width="5" height="5"/>';
    expect(svgSize(text)).toEqual({ width: 8, height: 8 });
    expect(svgSize("<svg><rect width='5' height='5'/></svg>")).toBeNull();
    expect(svgSize("not a drawing")).toBeNull();
  });
});

describe("svgImageUrl", () => {
  it("keeps the markup inside the address", () => {
    const text = '<svg onload="run()">#"é</svg>';
    const url = svgImageUrl(text);
    expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,[^<>"#]*$/);
    expect(decodeURIComponent(url!.slice(url!.indexOf(",") + 1))).toBe(text);
    expect(svgImageUrl("\ud800")).toBeNull();
  });
});

describe("zoom", () => {
  const size = { width: 200, height: 100 };

  it("fits without enlarging pixels, but does enlarge a drawing", () => {
    expect(fitZoom(size, { width: 100, height: 100 }, false)).toBe(0.5);
    expect(fitZoom(size, { width: 800, height: 800 }, false)).toBe(1);
    expect(fitZoom(size, { width: 800, height: 800 }, true)).toBe(4);
    expect(fitZoom(size, { width: 0, height: 0 }, true)).toBe(1);
  });

  it("steps over round numbers and stays in bounds", () => {
    expect(stepZoom(1, 1)).toBe(1.5);
    expect(stepZoom(0.6, -1)).toBe(0.5);
    expect(stepZoom(32, 1)).toBe(32);
    expect(clampZoom(100, size)).toBe(32);
    expect(clampZoom(100, { width: 10_000, height: 10 })).toBe(3);
    expect(zoomLabel(0.333)).toBe("33%");
    expect(zoomLabel(0.051)).toBe("5.1%");
  });
});

describe("readStart", () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (body: string) =>
    vi.stubGlobal("fetch", async () => new Response(body));
  const { signal } = new AbortController();

  it("reads a small file whole", async () => {
    respond("a,b\n1,é\n");
    expect(await readStart("x", signal)).toEqual({
      text: "a,b\n1,é\n",
      isCut: false,
    });
  });

  it("stops a large one after its last whole line", async () => {
    respond("a,b\n1,2\n3,4\n");
    expect(await readStart("x", signal, 10)).toEqual({
      text: "a,b\n1,2",
      isCut: true,
    });
  });

  it("fails when the file can't be read", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(readStart("x", signal)).rejects.toThrow();
  });
});
