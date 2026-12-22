import { describe, expect, it } from "vitest";

import { appendEntries } from "../store/use-console-store";
import { fitDevice } from "./preview-devices";
import {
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
