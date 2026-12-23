import { describe, expect, it } from "vitest";

import { pageElementAt } from "@/features/visual-edit/lib/test-page";

import { appendEntries } from "../store/use-console-store";
import { fitDevice } from "./preview-devices";
import {
  describeIssue,
  describePicked,
  parsePreviewMessage,
  projectFile,
} from "./preview-messages";
import { PREVIEW_SOURCE, previewScript } from "./preview-script";

const element = {
  tag: "button",
  text: "Save  now",
  selector: "#root > button",
  html: "<button>Save now</button>",
  path: "/settings",
  file: "src/App.tsx",
  line: null,
  components: ["Button", "App"],
};

describe("parsePreviewMessage", () => {
  it("accepts what the script sends and clips long text", () => {
    const parsed = parsePreviewMessage({
      source: PREVIEW_SOURCE,
      type: "console",
      entries: [{ level: "error", text: "x".repeat(10_000) }],
    });
    expect(parsed?.type === "console" && parsed.entries[0].text.length).toBe(
      4_100,
    );
  });

  it("refuses other messages and malformed ones", () => {
    expect(parsePreviewMessage("hi")).toBeNull();
    expect(parsePreviewMessage({ type: "console", entries: [] })).toBeNull();
    expect(
      parsePreviewMessage({
        source: PREVIEW_SOURCE,
        type: "location",
        kind: "load",
        href: "not a url",
      }),
    ).toBeNull();
  });
});

describe("picked elements", () => {
  it("normalises the source file frameworks report", () => {
    expect(projectFile("/home/project/src/App.vue")).toBe("src/App.vue");
    expect(projectFile("https://x.test/src/App.tsx?t=1")).toBe("src/App.tsx");
    expect(projectFile("app/(site)/[id]/page.tsx")).toBe(
      "app/(site)/[id]/page.tsx",
    );
    expect(projectFile("../../etc/passwd.txt")).toBeNull();
    expect(projectFile("node_modules/react/index.js")).toBeNull();
  });

  it("describes the element for the agent", () => {
    const snippet = describePicked(element);
    expect(snippet.fileName).toBe("<button>");
    expect(snippet.code).toContain("Source file: src/App.tsx");
    expect(snippet.code).toContain("<button> on /settings");
    expect(snippet.code).toContain("Button < App");
    expect(snippet.code).toContain("Text: Save now");
    expect(describePicked({ ...element, line: 12 }).code).toContain(
      "src/App.tsx:12",
    );
    expect(describePicked({ ...element, file: null }).code).not.toContain(
      "Source file",
    );
  });
});

describe("console entries", () => {
  it("folds repeats into a count", () => {
    const entries = appendEntries(
      [],
      [
        { level: "log", text: "a" },
        { level: "log", text: "a" },
        { level: "error", text: "a" },
      ],
    );
    expect(entries.map(({ count }) => count)).toEqual([2, 1]);
  });
});

describe("fitDevice", () => {
  it("shrinks to fit but never enlarges", () => {
    expect(fitDevice("phone", { width: 2000, height: 2000 }).scale).toBe(1);
    expect(fitDevice("phone", { width: 1000, height: 422 }).scale).toBe(0.5);
    expect(fitDevice("desktop", { width: 640, height: 400 })).toEqual({
      width: 1280,
      height: 800,
      scale: 0.5,
    });
  });
});

describe("previewScript", () => {
  it("is valid JavaScript that can sit in a script tag", () => {
    const script = previewScript("http://localhost:3000");
    expect(() => new Function(script)).not.toThrow();
    expect(script).not.toMatch(/<\/script/i);
  });
});

describe("page check", () => {
  const checked = (issue: object) =>
    parsePreviewMessage({
      source: PREVIEW_SOURCE,
      type: "checked",
      id: 1,
      path: "/about",
      issues: [
        {
          kind: "accessibility",
          rule: "image-alt",
          severity: "error",
          title: "Images must have alternative text",
          detail: "",
          url: "https://dequeuniversity.com/rules/axe/4.11/image-alt",
          count: 9,
          nodes: [
            {
              selector: "#root > img",
              html: '<img src="/a.png">',
              note: "No alt",
              file: "/home/project/src/App.tsx",
              line: 4,
            },
          ],
          ...issue,
        },
      ],
      metrics: { largestPaintMs: 1, layoutShift: 0, elements: 3 },
      failed: [],
    });

  it("keeps only links to the rules' own documentation", () => {
    const parsed = checked({ url: "javascript:alert(1)" });
    expect(parsed?.type === "checked" && parsed.issues[0].url).toBeNull();
    const good = checked({});
    expect(good?.type === "checked" && good.issues[0].url).toContain("axe");
  });

  it("describes a problem with its elements and files for the agent", () => {
    const parsed = checked({});
    if (parsed?.type !== "checked") throw new Error("not parsed");
    const text = describeIssue(parsed.issues[0], parsed.path);
    expect(text).toContain('check "image-alt" on /about');
    expect(text).toContain("9 elements have it; the first 1:");
    expect(text).toContain("Source file: src/App.tsx:4");
  });
});

it("sends the page a script any encoding reads the same", () => {
  const script = previewScript("https://flint.test");
  expect(script).not.toMatch(/[^\x00-\x7f]/);
  expect(() => new Function(script)).not.toThrow();
});

describe("visual editing messages", () => {
  const selected = (element: object) =>
    parsePreviewMessage({
      source: PREVIEW_SOURCE,
      type: "edit-selected",
      why: "click",
      element: { ...pageElementAt("src/App.tsx", "<p>a</p>", 0), ...element },
    });

  it("accepts an element and clips its HTML", () => {
    const parsed = selected({ html: "x".repeat(9_000) });
    expect(parsed?.type === "edit-selected" && parsed.element.html.length).toBe(
      2_100,
    );
  });

  it("refuses shapes the script never sends", () => {
    expect(selected({ tag: "p onclick=" })).toBeNull();
    expect(selected({ source: { kind: "file", file: "x" } })).toBeNull();
    expect(selected({ styles: { behavior: "url(x)" } })).toBeNull();
    expect(
      selected({
        source: {
          kind: "module",
          file: "a.tsx",
          line: 0,
          column: 1,
          hash: null,
        },
      }),
    ).toBeNull();
    expect(
      parsePreviewMessage({
        source: PREVIEW_SOURCE,
        type: "edit-key",
        action: "delete",
      }),
    ).toBeNull();
  });
});
