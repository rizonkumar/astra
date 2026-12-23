import { describe, expect, it } from "vitest";

import { agentRequest } from "./agent-request";
import { readHex } from "./color";
import { cssSwatches } from "./swatches";
import { pageElementAt } from "./test-page";
import { nudgeLength, readAlign, readLength, showLength } from "./values";

describe("lengths", () => {
  it("shows pixels without a unit and reads them back", () => {
    expect(showLength("16px")).toBe("16");
    expect(showLength("13.3333px")).toBe("13.33");
    expect(showLength("50%")).toBe("50%");
    expect(readLength(" 16 ", { min: 0 })).toBe("16px");
    expect(readLength("1.5rem", { min: 0 })).toBe("1.5rem");
    expect(readLength("auto", { min: 0 })).toBeNull();
    expect(readLength("auto", { min: 0, allowAuto: true })).toBe("auto");
    for (const typed of ["", "-", "-1", "1vw", "1px;", "99999"]) {
      expect(readLength(typed, { min: 0 })).toBeNull();
    }
  });

  it("nudges in the unit it has, within its limits", () => {
    expect(nudgeLength("16px", 1, { min: 0 })).toBe("17px");
    expect(nudgeLength("16px", -20, { min: 0 })).toBe("0px");
    expect(nudgeLength("1rem", 1, { min: 0 })).toBe("1.0625rem");
    expect(nudgeLength("auto", 10, { min: -100 })).toBe("10px");
  });

  it("reads the browser's alignments", () => {
    expect(
      ["start", "-webkit-center", "end", "justify"].map(readAlign),
    ).toEqual(["left", "center", "right", "justify"]);
  });
});

describe("colours", () => {
  it("reads hex codes as typed", () => {
    expect(readHex("#ABC")).toBe("#aabbcc");
    expect(readHex("112233")).toBe("#112233");
    expect(readHex("#12")).toBeNull();
  });

  it("finds the project's colour variables", () => {
    const css = `:root { --accent: #ff0000; --link: var(--accent); --gap: 4px; --font: serif; --bg: oklch(0.5 0.1 200); }
.x { --hidden: #000; }`;
    expect(
      cssSwatches(new Map([["src/app.css", css]])).map(({ name, value }) => [
        name,
        value.css,
      ]),
    ).toEqual([
      ["--accent", "#ff0000"],
      ["--link", "#ff0000"],
      ["--bg", "oklch(0.5 0.1 200)"],
    ]);
  });
});

it("fills the change in for the agent", () => {
  const element = pageElementAt("src/App.tsx", "<p>Hi</p>", 0);
  const { request, output } = agentRequest({
    element,
    target: null,
    changes: { text: "Hello", styles: { "font-size": { css: "18px" } } },
    reason: "It comes from props.",
    onlyThisOne: false,
  });
  expect(request).toContain('text: "Hello"');
  expect(request).toContain("font size: 18px");
  expect(request).toContain("It comes from props.");
  expect(output).toContain("src/App.tsx:1");
});
