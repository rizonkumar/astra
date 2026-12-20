import { describe, expect, it } from "vitest";

import {
  collapseState,
  countLines,
  detectLanguage,
  diffLineKind,
  hoistFencePaths,
  inlineFilePath,
  looksLikePath,
  parseFence,
  pathFromFirstLine,
  pathFromLabelLine,
  resolveLanguage,
} from "@/components/ai-elements/code/fence";

describe("resolveLanguage", () => {
  it.each([
    ["ts", "ts"],
    ["TypeScript", "ts"],
    ["tsx", "tsx"],
    ["javascript", "js"],
    ["jsx", "jsx"],
    ["json", "json"],
    ["css", "css"],
    ["html", "html"],
    ["markdown", "md"],
    ["md", "md"],
    ["py", "python"],
    ["python", "python"],
    ["bash", "sh"],
    ["sh", "sh"],
    ["zsh", "sh"],
    ["shell", "sh"],
    ["console", "sh"],
    ["yml", "yaml"],
    ["sql", "sql"],
    ["diff", "diff"],
    ["patch", "diff"],
    ["golang", "go"],
    ["rs", "rust"],
  ])("%s → %s", (name, id) => {
    expect(resolveLanguage(name)?.id).toBe(id);
  });

  it("knows nothing of unknown names", () => {
    expect(resolveLanguage("klingon")).toBeNull();
    expect(resolveLanguage("")).toBeNull();
    expect(resolveLanguage(null)).toBeNull();
  });

  it("gives every parsed language a file name the editor knows, but not diff", () => {
    expect(resolveLanguage("tsx")?.fileName).toBe("x.tsx");
    expect(resolveLanguage("bash")?.fileName).toBe("x.sh");
    expect(resolveLanguage("diff")?.fileName).toBeNull();
  });
});

describe("detectLanguage", () => {
  it("prefers the fence's language", () => {
    expect(
      detectLanguage({ fence: "python", path: "a.ts", code: "" })?.id,
    ).toBe("python");
  });

  it("falls back to the path's extension", () => {
    expect(detectLanguage({ path: "src/app/page.tsx", code: "x" })?.id).toBe(
      "tsx",
    );
    expect(detectLanguage({ path: "Dockerfile", code: "FROM node" })?.id).toBe(
      "dockerfile",
    );
  });

  it("keeps plain text plain", () => {
    expect(detectLanguage({ fence: "text", code: "{}" })).toBeNull();
    expect(detectLanguage({ code: "hello world" })).toBeNull();
  });

  it("guesses only unmistakable code", () => {
    expect(detectLanguage({ code: "#!/bin/bash\necho hi" })?.id).toBe("sh");
    expect(detectLanguage({ code: "#!/usr/bin/env python3\n" })?.id).toBe(
      "python",
    );
    expect(detectLanguage({ code: "$ npm install" })?.id).toBe("sh");
    expect(
      detectLanguage({ code: "diff --git a/x b/x\n--- a/x\n+++ b/x" })?.id,
    ).toBe("diff");
    expect(detectLanguage({ code: "--- a/x\n+++ b/x\n@@ -1 +1 @@" })?.id).toBe(
      "diff",
    );
    expect(detectLanguage({ code: '{ "a": 1 }' })?.id).toBe("json");
    expect(detectLanguage({ code: "{ not json" })).toBeNull();
    expect(detectLanguage({ code: "<!DOCTYPE html>\n<html>" })?.id).toBe(
      "html",
    );
  });
});

describe("looksLikePath", () => {
  it.each([
    "src/app/page.tsx",
    "./index.ts",
    "package.json",
    ".env.local",
    "docker/Dockerfile",
    "Makefile",
    "app/[id]/page.tsx",
    "src/(group)/layout.tsx",
  ])("%s is a path", (text) => {
    expect(looksLikePath(text)).toBe(true);
  });

  it.each([
    "hello",
    "1.2.3",
    "e.g",
    "https://example.com/a.js",
    "src/**/*.ts",
    "two words.ts",
    "useState",
    "a.",
  ])("%s is not a path", (text) => {
    expect(looksLikePath(text)).toBe(false);
  });
});

describe("parseFence", () => {
  it("reads a path after the language", () => {
    expect(parseFence("tsx", "src/app/page.tsx")).toMatchObject({
      languageName: "tsx",
      path: "src/app/page.tsx",
    });
    expect(parseFence("tsx", "src/app/page.tsx")?.language?.id).toBe("tsx");
  });

  it("reads lang:path", () => {
    const fence = parseFence("ts:src/lib/a.ts");
    expect(fence.path).toBe("src/lib/a.ts");
    expect(fence.language?.id).toBe("ts");
  });

  it("reads a path in place of the language", () => {
    const fence = parseFence("src/app/globals.css");
    expect(fence.path).toBe("src/app/globals.css");
    expect(fence.languageName).toBeNull();
    expect(fence.language?.id).toBe("css");
  });

  it("reads title= and file= attributes", () => {
    expect(parseFence("tsx", 'title="src/app/page.tsx"').path).toBe(
      "src/app/page.tsx",
    );
    expect(parseFence("py", "file=app/main.py {1,3}").path).toBe("app/main.py");
  });

  it("cleans ./ and leading slashes", () => {
    expect(parseFence("ts", "./src/a.ts").path).toBe("src/a.ts");
    expect(parseFence("ts", "/src/a.ts").path).toBe("src/a.ts");
  });

  it("ignores meta that is not a path", () => {
    expect(parseFence("ts", "{1,3} showLineNumbers").path).toBeNull();
    expect(parseFence("bash").path).toBeNull();
    expect(parseFence(null).language).toBeNull();
  });

  it("treats text fences as plain even with a path", () => {
    expect(parseFence("text", "notes.md").language).toBeNull();
  });
});

describe("pathFromFirstLine", () => {
  it.each([
    ["// src/app/page.tsx\nexport default 1", "src/app/page.tsx"],
    ["# File: app/main.py\nprint(1)", "app/main.py"],
    ["<!-- index.html -->\n<html>", "index.html"],
    ["/* styles/site.css */\nbody{}", "styles/site.css"],
    ["-- db/schema.sql\nselect 1", "db/schema.sql"],
  ])("%j → %s", (code, path) => {
    expect(pathFromFirstLine(code)).toBe(path);
  });

  it("ignores ordinary comments and shebangs", () => {
    expect(pathFromFirstLine("// TODO: fix this\nx")).toBeNull();
    expect(pathFromFirstLine("#!/usr/bin/env python\n")).toBeNull();
    expect(pathFromFirstLine("// Dockerfile")).toBeNull();
    expect(pathFromFirstLine("const a = 1;")).toBeNull();
  });
});

describe("pathFromLabelLine", () => {
  it.each([
    ["`src/app/page.tsx`", "src/app/page.tsx"],
    ["**src/app/page.tsx**", "src/app/page.tsx"],
    ["**src/app/page.tsx:**", "src/app/page.tsx"],
    ["**`src/app/page.tsx`**:", "src/app/page.tsx"],
    ["### src/app/page.tsx", "src/app/page.tsx"],
    ["File: `src/app/page.tsx`", "src/app/page.tsx"],
    ["**File:** `src/app/page.tsx`", "src/app/page.tsx"],
    ["src/app/page.tsx:", "src/app/page.tsx"],
  ])("%s → %s", (line, path) => {
    expect(pathFromLabelLine(line)).toBe(path);
  });

  it("ignores sentences", () => {
    expect(
      pathFromLabelLine("Update `src/app/page.tsx` like this:"),
    ).toBeNull();
    expect(pathFromLabelLine("Here is the code:")).toBeNull();
  });
});

describe("hoistFencePaths", () => {
  it("moves a lone path above a fence into the fence", () => {
    const markdown =
      "Here it is.\n\n`src/app/page.tsx`\n```tsx\nexport {}\n```";
    expect(hoistFencePaths(markdown)).toBe(
      "Here it is.\n\n```tsx src/app/page.tsx\nexport {}\n```",
    );
  });

  it("allows one blank line between the label and the fence", () => {
    expect(hoistFencePaths("**a.py**\n\n```python\nx = 1\n```")).toBe(
      "```python a.py\nx = 1\n```",
    );
  });

  it("puts the path in the language slot of a bare fence", () => {
    expect(hoistFencePaths("`a.ts`\n```\nlet a\n```")).toBe(
      "```a.ts\nlet a\n```",
    );
  });

  it("leaves fences that already name a path", () => {
    const markdown = "`b.ts`\n```ts a.ts\nlet a\n```";
    expect(hoistFencePaths(markdown)).toBe(markdown);
  });

  it("does not pair a label with a fence far below it", () => {
    const markdown = "`a.ts`\n\n\n```ts\nlet a\n```";
    expect(hoistFencePaths(markdown)).toBe(markdown);
  });

  it("does not pair across a paragraph", () => {
    const markdown = "`a.ts`\nChange it to:\n```ts\nlet a\n```";
    expect(hoistFencePaths(markdown)).toBe(markdown);
  });

  it("never touches lines inside code", () => {
    const markdown = "```md\n`a.ts`\n```ts\n```\n";
    expect(hoistFencePaths(markdown)).toBe(markdown);
  });

  it("handles an unclosed fence while streaming", () => {
    expect(hoistFencePaths("`a.ts`\n```ts\nlet a")).toBe("```ts a.ts\nlet a");
    expect(hoistFencePaths("`a.ts`\n```")).toBe("```a.ts");
  });

  it("returns text without fences unchanged", () => {
    const markdown = "`a.ts` is the file.";
    expect(hoistFencePaths(markdown)).toBe(markdown);
  });
});

describe("collapseState", () => {
  it("shows short blocks whole", () => {
    expect(collapseState(25, false)).toEqual({
      collapsible: false,
      collapsed: false,
      visible: 25,
      hidden: 0,
    });
  });

  it("collapses blocks over 25 lines to 20", () => {
    expect(collapseState(26, false)).toEqual({
      collapsible: true,
      collapsed: true,
      visible: 20,
      hidden: 6,
    });
  });

  it("shows all lines once expanded", () => {
    expect(collapseState(80, true)).toEqual({
      collapsible: true,
      collapsed: false,
      visible: 80,
      hidden: 0,
    });
  });
});

describe("countLines", () => {
  it("counts lines without a trailing newline's empty line", () => {
    expect(countLines("")).toBe(1);
    expect(countLines("a")).toBe(1);
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("a\n\nb")).toBe(3);
  });
});

describe("diffLineKind", () => {
  it("tints added, removed and hunk lines", () => {
    expect(diffLineKind("+ added")).toBe("add");
    expect(diffLineKind("- removed")).toBe("del");
    expect(diffLineKind("@@ -1,2 +1,3 @@")).toBe("hunk");
    expect(diffLineKind("--- a/x")).toBe("meta");
    expect(diffLineKind("+++ b/x")).toBe("meta");
    expect(diffLineKind("diff --git a/x b/x")).toBe("meta");
    expect(diffLineKind(" context")).toBeNull();
  });
});

describe("inlineFilePath", () => {
  it("reads file paths, dropping line suffixes", () => {
    expect(inlineFilePath("src/app/page.tsx")).toBe("src/app/page.tsx");
    expect(inlineFilePath("./src/a.ts:12")).toBe("src/a.ts");
    expect(inlineFilePath("src/a.ts:12:4")).toBe("src/a.ts");
  });

  it("ignores code that is not a path", () => {
    expect(inlineFilePath("useState")).toBeNull();
    expect(inlineFilePath("npm run dev")).toBeNull();
  });

  it("leaves dotted names to the project lookup", () => {
    // Reads like a file; it links only if the project has one by that name.
    expect(inlineFilePath("console.log")).toBe("console.log");
  });
});
