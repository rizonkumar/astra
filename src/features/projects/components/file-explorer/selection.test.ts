import { describe, expect, it, vi } from "vitest";

import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";
import {
  canDropAll,
  collectTextFiles,
  describeEntries,
  rangeBetween,
  rowAfterDelete,
  toDragged,
  topmost,
  type TreeEntry,
} from "./selection";

const id = (value: string) => value as Id<"files">;

const entry = (
  path: string,
  type: "file" | "folder" = "file",
  binary = false,
): TreeEntry => {
  const at = path.lastIndexOf("/");
  return {
    _id: id(path),
    type,
    parentId: at === -1 ? undefined : id(path.slice(0, at)),
    name: path.slice(at + 1),
    path,
    binary,
  };
};

const child = (path: string, type: "file" | "folder" = "file") =>
  entry(path, type) as unknown as FileEntry;

describe("rangeBetween", () => {
  const rows = ["a", "b", "c", "d"].map(id);

  it("goes both ways and includes both ends", () => {
    expect(rangeBetween(rows, id("b"), id("d"))).toEqual(["b", "c", "d"]);
    expect(rangeBetween(rows, id("c"), id("a"))).toEqual(["a", "b", "c"]);
  });

  it("is the row alone when the anchor isn't shown", () => {
    expect(rangeBetween(rows, id("x"), id("b"))).toEqual(["b"]);
    expect(rangeBetween(rows, null, id("b"))).toEqual(["b"]);
  });
});

describe("topmost", () => {
  it("drops what is inside a selected folder, at any depth", () => {
    const entries = [
      entry("src", "folder"),
      entry("src/lib/deep.ts"),
      entry("src-old/a.ts"),
      entry("b.ts"),
    ];
    expect(topmost(entries).map((item) => item.path)).toEqual([
      "src",
      "src-old/a.ts",
      "b.ts",
    ]);
  });
});

describe("describeEntries", () => {
  it("counts files and folders", () => {
    expect(describeEntries([entry("a"), entry("b")])).toBe("2 files");
    expect(describeEntries([entry("a"), entry("b", "folder")])).toBe(
      "1 file and 1 folder",
    );
  });
});

describe("canDropAll", () => {
  const dragged = [entry("src/a.ts"), entry("src/lib", "folder")].map(
    toDragged,
  );

  it("takes them when one at least would move", () => {
    expect(canDropAll(dragged, id("docs"), "docs")).toBe(true);
    expect(canDropAll(dragged, id("src"), "src")).toBe(false);
    expect(
      canDropAll([...dragged, toDragged(entry("b.ts"))], id("src"), "src"),
    ).toBe(true);
  });

  it("refuses a folder that is one of them, or inside one", () => {
    expect(canDropAll(dragged, id("src/lib"), "src/lib")).toBe(false);
    expect(canDropAll(dragged, id("src/lib/x"), "src/lib/x")).toBe(false);
  });
});

describe("rowAfterDelete", () => {
  const rows = [
    entry("src", "folder"),
    entry("src/lib", "folder"),
    entry("src/lib/a.ts"),
    entry("src/b.ts"),
    entry("src/c.ts"),
  ];
  const after = (focused: string, ...deleted: string[]) =>
    rowAfterDelete(
      rows,
      id(focused),
      deleted.map((path) => entry(path)),
    )?.path;

  it("goes to the next row that stays, past what is in a deleted folder", () => {
    expect(after("src/b.ts", "src/b.ts")).toBe("src/c.ts");
    expect(after("src/lib", "src/lib", "src/b.ts")).toBe("src/c.ts");
  });

  it("goes up when nothing below stays, and nowhere when nothing does", () => {
    expect(after("src/c.ts", "src/c.ts", "src/b.ts")).toBe("src/lib/a.ts");
    expect(after("src", "src")).toBeUndefined();
  });

  it("starts at the deleted rows when the focused one isn't shown", () => {
    expect(after("elsewhere", "src/b.ts")).toBe("src/c.ts");
  });
});

describe("collectTextFiles", () => {
  it("lists a file once when its folder is selected too", async () => {
    const list = vi.fn(async (folder: Id<"files">) =>
      folder === "src"
        ? [child("src/lib", "folder"), child("src/a.ts")]
        : [child("src/lib/b.ts")],
    );
    const { files, more } = await collectTextFiles(
      [
        entry("src", "folder"),
        entry("src/a.ts"),
        entry("logo.png", "file", true),
      ],
      4,
      list,
    );
    expect(files.map((file) => file.path)).toEqual([
      "src/a.ts",
      "src/lib/b.ts",
    ]);
    expect(more).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("stops at the limit and says so", async () => {
    const list = vi.fn(async () => [child("src/x.ts")]);
    const { files, more } = await collectTextFiles(
      [entry("a.ts"), entry("b.ts"), entry("c.ts"), entry("src", "folder")],
      2,
      list,
    );
    expect(files.map((file) => file.path)).toEqual(["a.ts", "b.ts"]);
    expect(more).toBe(true);
    expect(list).not.toHaveBeenCalled();
  });
});
