import { describe, expect, it } from "vitest";

import {
  addSnippet,
  binaryMeta,
  clashDirs,
  fileTypeLabel,
  formatSize,
  isImageFile,
  matchesAction,
  rankContextFiles,
  snippetRange,
  visibleCount,
} from "./context-files";

const file = (path: string) => {
  const name = path.split("/").pop()!;
  return { name, path, nameStart: path.length - name.length };
};

describe("snippets", () => {
  const lines = { path: "src/a.ts", code: "a", fromLine: 3, toLine: 7 };

  it("has a range for lines of a file only", () => {
    expect(snippetRange(lines)).toBe("3-7");
    expect(snippetRange({ ...lines, toLine: 3 })).toBe("3");
    expect(snippetRange({ ...lines, path: "<button>" })).toBeNull();
    const output = { path: "$ npm run build", fromLine: 0, toLine: 0 };
    expect(snippetRange(output)).toBeNull();
  });

  it("doesn't attach the same one twice", () => {
    const other = { ...lines, code: "b" };
    expect(addSnippet([lines, other], lines)).toEqual([other, lines]);
  });
});

describe("clashDirs", () => {
  it("leaves unique names alone", () => {
    expect(clashDirs(["src/app/page.tsx", "src/lib/weather.ts"]).size).toBe(0);
  });

  it("gives clashing names the shortest folder that tells them apart", () => {
    const dirs = clashDirs([
      "src/app/index.ts",
      "src/lib/index.ts",
      "README.md",
    ]);
    expect(dirs.get("src/app/index.ts")).toBe("app");
    expect(dirs.get("src/lib/index.ts")).toBe("lib");
    expect(dirs.has("README.md")).toBe(false);
  });

  it("walks up until the folders differ", () => {
    const dirs = clashDirs(["a/ui/button.tsx", "b/ui/button.tsx"]);
    expect(dirs.get("a/ui/button.tsx")).toBe("a/ui");
    expect(dirs.get("b/ui/button.tsx")).toBe("b/ui");
  });

  it("marks a root file with ./", () => {
    const dirs = clashDirs(["index.ts", "src/index.ts"]);
    expect(dirs.get("index.ts")).toBe("./");
    expect(dirs.get("src/index.ts")).toBe("src");
  });
});

describe("sizes and types", () => {
  it("formats sizes", () => {
    expect(formatSize(830)).toBe("830 B");
    expect(formatSize(120 * 1024)).toBe("120 KB");
    expect(formatSize(1.44 * 1024 * 1024)).toBe("1.4 MB");
  });

  it("labels the type from the extension, then the stored type", () => {
    expect(fileTypeLabel("fonts/inter.woff2")).toBe("WOFF2");
    expect(fileTypeLabel("LICENSE", "application/pdf")).toBe("PDF");
    expect(fileTypeLabel("blob", "application/octet-stream")).toBe("Binary");
  });

  it("describes binaries only", () => {
    const info = { path: "a.png", exists: true, binary: true, size: 2048 };
    expect(binaryMeta("a.png", info)).toBe("PNG · 2 KB");
    expect(binaryMeta("a.ts", { ...info, binary: false })).toBeNull();
    expect(binaryMeta("a.zip", { ...info, size: null })).toBe("ZIP");
  });

  it("detects images by stored type or extension", () => {
    const binary = { path: "x", exists: true, binary: true };
    expect(isImageFile("x", { ...binary, contentType: "image/webp" })).toBe(
      true,
    );
    expect(isImageFile("a/b.JPG", binary)).toBe(true);
    expect(isImageFile("a/b.pdf", binary)).toBe(false);
    expect(isImageFile("a/b.png", { ...binary, binary: false })).toBe(false);
  });
});

describe("visibleCount", () => {
  it("shows up to three, else two behind +N", () => {
    expect(visibleCount(3, false)).toBe(3);
    expect(visibleCount(4, false)).toBe(2);
    expect(visibleCount(6, true)).toBe(6);
  });
});

describe("rankContextFiles", () => {
  const files = [
    "src/app/page.tsx",
    "src/app/layout.tsx",
    "src/components/weather-card.tsx",
    "src/lib/weather.ts",
    "README.md",
  ].map(file);

  it("lists recent files first when nothing is typed", () => {
    const ranked = rankContextFiles(files, ["src/lib/weather.ts"], "");
    expect(ranked[0]).toMatchObject({
      file: { path: "src/lib/weather.ts" },
      isRecent: true,
    });
    expect(ranked).toHaveLength(files.length);
  });

  it("fuzzy matches and leaves out attached paths", () => {
    const ranked = rankContextFiles(files, [], "wcard", {
      exclude: ["src/lib/weather.ts"],
    });
    expect(ranked.map((result) => result.file.path)).toEqual([
      "src/components/weather-card.tsx",
    ]);
    expect(ranked[0].indices.length).toBe(5);
  });

  it("nudges recent files up among matches", () => {
    const plain = rankContextFiles(files, [], "weather");
    expect(plain[0].file.path).toBe("src/lib/weather.ts");
    const recent = rankContextFiles(
      files,
      ["src/components/weather-card.tsx"],
      "weather",
    );
    expect(recent[0].file.path).toBe("src/components/weather-card.tsx");
  });
});

describe("matchesAction", () => {
  it("matches empty and fuzzy queries", () => {
    expect(matchesAction("", "Open tabs")).toBe(true);
    expect(matchesAction("tabs", "Open tabs")).toBe(true);
    expect(matchesAction("sel", "Open tabs")).toBe(false);
  });
});
