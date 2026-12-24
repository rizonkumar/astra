import { describe, expect, it } from "vitest";

import {
  readAll,
  readWrappedLine,
  type TerminalBuffer,
} from "./terminal-buffer";
import {
  findLinks,
  localPort,
  serverOnPort,
  toProjectPath,
  toWebAddress,
} from "./terminal-links";

const FILES = new Set([
  "src/a.ts",
  "src/app/(shop)/[id]/page.tsx",
  "README.md",
  "Makefile",
  "src/café.ts",
]);
const find = (text: string) => findLinks(text, (path) => FILES.has(path));
/** What is underlined, and where it goes. */
const shown = (text: string) =>
  find(text).map((link) => [
    text.slice(link.start, link.end),
    link.kind === "url"
      ? link.url
      : [link.path, link.line, link.column].filter(Boolean).join(":"),
  ]);

describe("findLinks", () => {
  it("finds files with their line and column", () => {
    expect(shown("src/a.ts:12:5 - error TS2322")).toEqual([
      ["src/a.ts:12:5", "src/a.ts:12:5"],
    ]);
    expect(shown("src/a.ts(12,5): error TS2322")).toEqual([
      ["src/a.ts(12,5)", "src/a.ts:12:5"],
    ]);
    expect(shown("  at render (/home/project/src/a.ts:3:14)")).toEqual([
      ["/home/project/src/a.ts:3:14", "src/a.ts:3:14"],
    ]);
    expect(
      shown("at file:///home/flint-branches/b1-2/src/a.ts:3 and ./README.md."),
    ).toEqual([
      ["file:///home/flint-branches/b1-2/src/a.ts:3", "src/a.ts:3"],
      ["./README.md", "README.md"],
    ]);
  });

  it("knows folders in brackets, names without an ending, and accents", () => {
    expect(
      shown("(src/app/(shop)/[id]/page.tsx:1) Makefile src/café.ts"),
    ).toEqual([
      ["src/app/(shop)/[id]/page.tsx:1", "src/app/(shop)/[id]/page.tsx:1"],
      ["Makefile", "Makefile"],
      ["src/café.ts", "src/café.ts"],
    ]);
  });

  it("leaves text alone that isn't a file of the project", () => {
    expect(
      find(
        "node.js v1.2.3 src/b.ts:1 ../src/a.ts /etc/src/a.ts lib/src/a.ts node_modules/x/README.md",
      ),
    ).toEqual([]);
  });

  it("finds addresses without the text around them", () => {
    expect(
      shown(
        "See https://a.dev/x_(y)?q=1. (or http://b.dev/z), 'https://c.dev'",
      ),
    ).toEqual([
      ["https://a.dev/x_(y)?q=1", "https://a.dev/x_(y)?q=1"],
      ["http://b.dev/z", "http://b.dev/z"],
      ["https://c.dev", "https://c.dev"],
    ]);
  });

  it("doesn't find files inside an address", () => {
    expect(shown("http://localhost:5173/src/a.ts:12:5")).toHaveLength(1);
  });

  it("is quick on lines made to be slow", () => {
    const started = performance.now();
    for (const text of [
      "a".repeat(5000),
      "a/".repeat(2500),
      "[a".repeat(2500),
      "(a)".repeat(1500),
      "https://" + ")".repeat(3000),
    ]) {
      find(text);
    }
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("addresses", () => {
  it("only takes http and https", () => {
    expect(toWebAddress("https://a.dev")?.host).toBe("a.dev");
    for (const text of [
      "javascript:alert(1)",
      "file:///etc/hosts",
      "data:,a",
      "a",
    ]) {
      expect(toWebAddress(text)).toBeNull();
    }
  });

  it("tells this machine from others", () => {
    const portOf = (text: string) => localPort(new URL(text));
    expect(portOf("http://localhost:5173/a")).toBe(5173);
    expect(portOf("http://127.0.0.1:3000")).toBe(3000);
    expect(portOf("http://0.0.0.0")).toBe(80);
    expect(portOf("http://[::1]:8080")).toBe(8080);
    expect(portOf("https://localhost.example.com:5173")).toBeNull();
  });

  it("finds whose server is on a port", () => {
    const servers = {
      previewUrl: "https://x--5173--y.example",
      branchServers: {
        b1: { previewUrl: "https://x--4301--y.example" },
        b2: { previewUrl: null },
      },
    };
    expect(serverOnPort(servers, 5173)).toEqual({ branchId: null });
    expect(serverOnPort(servers, 4301)).toEqual({ branchId: "b1" });
    expect(serverOnPort(servers, 517)).toBeNull();
  });
});

describe("toProjectPath", () => {
  it("refuses paths outside the project", () => {
    expect(toProjectPath("/home/other/a.ts")).toBeNull();
    expect(toProjectPath("../a.ts")).toBeNull();
  });

  it("knows whose folder a full path is in", () => {
    expect(toProjectPath("/home/project/a.ts")).toEqual({
      path: "a.ts",
      branchId: null,
    });
    expect(toProjectPath("/home/flint-branches/b1-12/a.ts")).toEqual({
      path: "a.ts",
      branchId: "b1",
    });
    expect(toProjectPath("./a.ts")).toEqual({ path: "a.ts" });
  });
});

/** A buffer of `columns` wide rows; wide characters take two cells. */
const bufferOf = (lines: string[], columns: number): TerminalBuffer => {
  const rows: { isWrapped: boolean; cells: [string, number][] }[] = [];
  for (const line of lines) {
    let cells: [string, number][] = [];
    const push = (isWrapped: boolean) => rows.push({ isWrapped, cells });
    let wrapped = false;
    for (const char of line) {
      const width = /\p{Script=Han}/u.test(char) ? 2 : 1;
      if (cells.length + width > columns) {
        push(wrapped);
        cells = [];
        wrapped = true;
      }
      cells.push([char, width]);
      if (width === 2) cells.push(["", 0]);
    }
    push(wrapped);
  }
  return {
    length: rows.length,
    getLine: (row) => {
      const line = rows[row];
      return (
        line && {
          isWrapped: line.isWrapped,
          length: columns,
          getCell: (column) => {
            const [chars, width] = line.cells[column] ?? ["", 1];
            return { getChars: () => chars, getWidth: () => width };
          },
          translateToString: (trimRight) => {
            const text = line.cells
              .map(([chars]) => chars)
              .join("")
              .padEnd(columns);
            return trimRight ? text.trimEnd() : text;
          },
        }
      );
    },
  };
};

describe("terminal buffer", () => {
  it("reads a wrapped line whole, from any of its rows", () => {
    const buffer = bufferOf(["first", "at src/a.ts:12:5"], 10);
    for (const row of [1, 2]) {
      const { text, cells } = readWrappedLine(buffer, row, 10);
      expect(text.trimEnd()).toBe("at src/a.ts:12:5");
      expect(cells[text.indexOf("12:5")]).toEqual({
        row: 2,
        column: 2,
        width: 1,
      });
    }
  });

  it("counts wide characters as two cells", () => {
    const { text, cells } = readWrappedLine(bufferOf(["中 a"], 10), 0, 10);
    expect(text.trimEnd()).toBe("中 a");
    expect(cells[2]).toEqual({ row: 0, column: 3, width: 1 });
  });

  it("copies everything without the wrapping and the empty end", () => {
    const buffer = bufferOf(["one two three", "", "four", "", ""], 5);
    expect(readAll(buffer)).toBe("one two three\n\nfour");
  });
});
