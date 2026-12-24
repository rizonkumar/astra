import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findRanges } from "./find-dom";

/** Just enough of a page for what `find-dom` reads. */
class FakeText {
  constructor(public data: string) {}
}
type Child = FakeElement | FakeText;
class FakeElement {
  tagName: string;
  childNodes: Child[];
  constructor(
    tag: string,
    private attributes: Record<string, string>,
    children: (Child | string)[],
  ) {
    this.tagName = tag === "svg" ? tag : tag.toUpperCase();
    this.childNodes = children.map((child) =>
      typeof child === "string" ? new FakeText(child) : child,
    );
  }
  get classList() {
    const names = (this.attributes.class ?? "").split(" ");
    return { contains: (name: string) => names.includes(name) };
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  querySelector(tag: string): FakeElement | null {
    for (const child of this.childNodes) {
      if (!(child instanceof FakeElement)) continue;
      if (child.tagName === tag.toUpperCase()) return child;
      const inside = child.querySelector(tag);
      if (inside) return inside;
    }
    return null;
  }
}
class FakeRange {
  start?: [FakeText, number];
  end?: [FakeText, number];
  setStart(node: FakeText, offset: number) {
    this.start = [node, offset];
  }
  setEnd(node: FakeText, offset: number) {
    this.end = [node, offset];
  }
}

const el = (
  tag: string,
  attributes: Record<string, string>,
  ...children: (Child | string)[]
) => new FakeElement(tag, attributes, children);

const find = (root: FakeElement, query: string) =>
  (findRanges(root as unknown as Element, query) as unknown as FakeRange[]).map(
    ({ start, end }) => [
      start![0].data.slice(start![1]),
      end![0].data.slice(0, end![1]),
    ],
  );

describe("findRanges", () => {
  beforeEach(() => {
    vi.stubGlobal("Text", FakeText);
    vi.stubGlobal("Element", FakeElement);
    vi.stubGlobal("document", { createRange: () => new FakeRange() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads through bold words but not into the next paragraph", () => {
    const reply = el(
      "div",
      {},
      el("p", {}, "Fix ", el("strong", {}, "log"), "in"),
      el("p", {}, "log"),
      el("p", {}, "in"),
    );
    expect(find(reply, "login")).toEqual([["log", "in"]]);
  });

  it("keeps code lines apart and leaves out their numbers", () => {
    const line = (number: string, code: string) =>
      el(
        "span",
        { class: "flex" },
        el("span", { "aria-hidden": "true" }, number),
        el("span", {}, code),
      );
    const code = el("pre", {}, el("code", {}, line("1", "a"), line("2", "b")));
    expect(find(code, "1")).toEqual([]);
    expect(find(code, "ab")).toEqual([]);
    expect(find(code, "b")).toEqual([["b", "b"]]);
  });

  it("leaves out buttons and hidden words, but not file links", () => {
    const reply = el(
      "p",
      {},
      el("button", {}, "Show all"),
      el("span", { class: "sr-only" }, "opens in a new tab"),
      el("button", {}, el("code", {}, "app.tsx")),
    );
    expect(find(reply, "show")).toEqual([]);
    expect(find(reply, "tab")).toEqual([]);
    expect(find(reply, "app")).toEqual([["app.tsx", "app"]]);
  });
});
