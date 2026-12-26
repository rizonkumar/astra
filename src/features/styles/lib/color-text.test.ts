import { describe, expect, it } from "vitest";

import { parseColor, toHexText, writeColor } from "./color-text";

const hexOf = (text: string) => {
  const parsed = parseColor(text);
  return parsed && toHexText(parsed.rgba);
};

describe("parseColor", () => {
  it.each([
    ["#fff", "#ffffff"],
    ["#F008", "#ff000088"],
    ["#12345680", "#12345680"],
    ["rebeccapurple", "#663399"],
    ["RED", "#ff0000"],
    ["rgb(255, 0, 0)", "#ff0000"],
    ["rgba(255,0,0,.5)", "#ff000080"],
    ["rgb(100% 0% 0% / 50%)", "#ff000080"],
    ["hsl(120, 100%, 25%)", "#008000"],
    ["hsl(120deg 100 25)", "#008000"],
    ["hsl(-0.5turn 100% 50%)", "#00ffff"],
    ["hwb(120 0% 50%)", "#008000"],
    ["lab(54.29 80.8 69.89)", "#ff0000"],
    ["lch(54.29 106.84 40.86)", "#ff0000"],
    ["oklab(0.628 0.2249 0.1258)", "#ff0000"],
    ["oklch(0.628 0.2577 29.23)", "#ff0000"],
    ["oklch(62.8% 0.2577 29.23)", "#ff0000"],
    ["oklch(1 0 0)", "#ffffff"],
  ])("%s is %s", (text, hex) => {
    expect(hexOf(text)).toBe(hex);
  });

  it.each([
    "#12",
    "#12345",
    "bleu",
    "rgb(from red r g b)",
    "rgb(var(--x))",
    "rgb(1 2)",
    "rgb(1, 2 3)",
    "oklch(none 0 0)",
    "hsl(1px 2% 3%)",
    "color(display-p3 1 0 0)",
    "constructor(1 2 3)",
  ])("doesn't read %s", (text) => {
    expect(parseColor(text)).toBeNull();
  });
});

describe("writeColor", () => {
  const green = { red: 0, green: 128 / 255, blue: 0 };
  const change = (text: string, alpha?: number) => {
    const parsed = parseColor(text)!;
    return writeColor({ ...green, alpha: alpha ?? parsed.rgba.alpha }, parsed);
  };

  it.each([
    ["#123456", "#008000"],
    ["#ABCDEF", "#008000"],
    ["#abc", "#008000"],
    ["#12345680", "#00800080"],
    ["red", "#008000"],
    ["rgb(1, 2, 3)", "rgb(0, 128, 0)"],
    ["rgb(1,2,3)", "rgb(0,128,0)"],
    ["rgba(1, 2, 3, 0.4)", "rgba(0, 128, 0, 0.4)"],
    ["rgb(1 2 3 / 40%)", "rgb(0 128 0 / 40%)"],
    ["rgb(1% 2% 3%)", "rgb(0% 50.2% 0%)"],
    ["hsl(1, 2%, 3%)", "hsl(120, 100%, 25.1%)"],
    ["hsl(1deg 2% 3%)", "hsl(120deg 100% 25.1%)"],
    ["hwb(1 2% 3%)", "hwb(120 0% 49.8%)"],
    ["oklch(0.7 0.1 20)", "oklch(0.5198 0.1769 142.5)"],
    ["oklch(70% 0.1 20)", "oklch(52% 0.1769 142.5)"],
  ])("%s turns into %s", (text, expected) => {
    expect(change(text)).toBe(expected);
  });

  it("uses the short form again when it fits", () => {
    const parsed = parseColor("#ABC")!;
    const color = { red: 1, green: 0.8, blue: 0, alpha: 1 };
    expect(writeColor(color, parsed)).toBe("#FC0");
    expect(writeColor({ ...color, alpha: 0.2 }, parsed)).toBe("#FC03");
  });

  it("keeps the colour's own text when only the opacity changes", () => {
    const fade = (text: string, alpha: number) => {
      const parsed = parseColor(text)!;
      return writeColor({ ...parsed.rgba, alpha }, parsed);
    };
    expect(fade("oklch(0.62 0.19 259.8)", 0.5)).toBe(
      "oklch(0.62 0.19 259.8 / 0.5)",
    );
    expect(fade("rgb(1, 2, 3)", 0.5)).toBe("rgba(1, 2, 3, 0.5)");
    expect(fade("rgb(1 2 3 / 40%)", 0.75)).toBe("rgb(1 2 3 / 75%)");
    expect(fade("rgb(1 2 3 / 0.4)", 1)).toBe("rgb(1 2 3)");
    expect(fade("rgba(1, 2, 3, 0.4)", 1)).toBe("rgba(1, 2, 3, 1)");
    expect(fade("red", 0.5)).toBe("#ff000080");
  });

  it("leaves the hue alone for a grey", () => {
    const grey = { red: 0.5, green: 0.5, blue: 0.5, alpha: 1 };
    expect(writeColor(grey, parseColor("oklch(0.7 0.1 20)")!)).toMatch(
      /^oklch\(0\.59\d* 0 20\)$/,
    );
    expect(writeColor(grey, parseColor("hsl(20 10% 20%)")!)).toBe(
      "hsl(20 0% 50%)",
    );
  });

  it("changes nothing when nothing changed", () => {
    for (const text of ["#ABCDEF", "Red", "hsl(1.5TURN 2% 3%)", "#abcf"]) {
      const parsed = parseColor(text)!;
      expect(writeColor(parsed.rgba, parsed)).toBe(text);
    }
  });
});
