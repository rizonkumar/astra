import { afterEach, describe, expect, it, vi } from "vitest";

import { applyAppearance } from "@/lib/appearance/apply";
import { APPEARANCE_CONFIG } from "@/lib/appearance/options";

/** A minimal <html> stand-in: records attributes and style properties. */
const fakeRoot = () => {
  const attributes = new Map<string, string>();
  const properties = new Map<string, string>();
  const classes = new Set<string>();
  return {
    attributes,
    properties,
    classes,
    root: {
      setAttribute: (name: string, value: string) =>
        attributes.set(name, value),
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
      },
      style: {
        colorScheme: "",
        setProperty: (name: string, value: string) =>
          properties.set(name, value),
        removeProperty: (name: string) => properties.delete(name),
      },
    },
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const apply = (prefs: Record<string, unknown>) => {
  const dom = fakeRoot();
  vi.stubGlobal("document", { documentElement: dom.root });
  applyAppearance(APPEARANCE_CONFIG, prefs);
  return dom;
};

describe("applyAppearance validation", () => {
  it("passes through a known icon theme and an in-range line height", () => {
    const { attributes, properties } = apply({
      iconTheme: "mono",
      editorLineHeight: 1.8,
    });
    expect(attributes.get("data-icon-theme")).toBe("mono");
    expect(properties.get("--editor-line-height")).toBe("1.8");
  });

  it("falls back to the defaults for tampered storage values", () => {
    for (const iconTheme of ['x" onload="alert(1)', "unknown", 42]) {
      expect(apply({ iconTheme }).attributes.get("data-icon-theme")).toBe(
        "color",
      );
    }
    for (const editorLineHeight of [
      "9; background:url(x)",
      0,
      99,
      Number.NaN,
      "abc",
    ]) {
      expect(
        apply({ editorLineHeight }).properties.get("--editor-line-height"),
      ).toBe("1.6");
    }
  });
});

describe("contrast", () => {
  const contrast = (value: unknown, more?: boolean) => {
    if (more !== undefined) {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: more && query === "(prefers-contrast: more)",
      }));
    }
    return apply({ contrast: value }).attributes.get("data-contrast");
  };

  it("follows the system unless the user chose", () => {
    expect(contrast("system", true)).toBe("high");
    expect(contrast("system", false)).toBe("normal");
    expect(contrast(undefined, true)).toBe("high");
    expect(contrast("normal", true)).toBe("normal");
    expect(contrast("high", false)).toBe("high");
  });

  it("reads tampered storage as the system's choice", () => {
    expect(contrast('high" onload="x', false)).toBe("normal");
    expect(contrast(7, true)).toBe("high");
  });

  it("works in a browser without media queries", () => {
    expect(contrast("system")).toBe("normal");
  });
});
