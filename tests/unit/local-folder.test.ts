import { describe, expect, it } from "vitest";

import {
  MAX_IMPORTED_BINARY_BYTES,
  MAX_IMPORTED_FILES,
  MAX_IMPORT_BYTES,
  MAX_TEXT_BYTES,
} from "@/features/projects/lib/file-limits";
import { detectStack } from "@/features/projects/lib/local-folder/detect-stack";
import {
  ALWAYS_IGNORED,
  scanEntry,
  scanFileList,
  scanHandle,
  type SkipCounts,
} from "@/features/projects/lib/local-folder/scan";
import {
  describeDropped,
  describeImport,
} from "@/features/projects/lib/local-folder/summary";

/** A File as `<input webkitdirectory>` gives it, with its relative path. */
const fileAt = (relativePath: string, content: string | number = "x") => {
  const body = typeof content === "number" ? new Uint8Array(content) : content;
  const file = new File([body], relativePath.split("/").at(-1)!);
  Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
  return file;
};

const fileList = (files: File[]) => files as unknown as FileList;

const paths = (scan: { files: { path: string }[] }) =>
  scan.files.map((f) => f.path).sort();

const noSkips: SkipCounts = {
  ignored: 0,
  ignoredNames: [],
  tooLarge: 0,
  overLimit: 0,
};

describe("file limits", () => {
  it("keep text under Convex's 1 MiB document cap", () => {
    expect(MAX_TEXT_BYTES).toBeLessThan(1024 * 1024);
    expect(MAX_IMPORTED_BINARY_BYTES).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
    expect(MAX_IMPORTED_FILES).toBe(1500);
  });
});

describe("scanFileList", () => {
  it("keeps project files and skips dependencies, build output and junk", async () => {
    const scan = await scanFileList(
      fileList([
        fileAt("app/package.json", "{}"),
        fileAt("app/src/index.ts"),
        fileAt("app/node_modules/react/index.js"),
        fileAt("app/node_modules/react/package.json"),
        fileAt("app/.git/HEAD"),
        fileAt("app/dist/bundle.js"),
        fileAt("app/src/.DS_Store"),
      ]),
    );
    expect(scan.rootName).toBe("app");
    expect(paths(scan)).toEqual(["package.json", "src/index.ts"]);
    expect(scan.skipped.ignored).toBe(5);
    expect(scan.skipped.ignoredNames).toEqual([
      "node_modules",
      ".git",
      "dist",
      ".DS_Store",
    ]);
  });

  it("applies the root .gitignore to files and folders", async () => {
    const scan = await scanFileList(
      fileList([
        fileAt("app/.gitignore", "*.log\nsecret/\n"),
        fileAt("app/a.ts"),
        fileAt("app/debug.log"),
        fileAt("app/secret/key.txt"),
        fileAt("app/src/secret"),
      ]),
    );
    expect(paths(scan)).toEqual([".gitignore", "a.ts", "src/secret"]);
    expect(scan.skipped.ignored).toBe(2);
    // .gitignore hits aren't well-known names.
    expect(scan.skipped.ignoredNames).toEqual([]);
  });

  it("follows a folder's own .gitignore in that folder only", async () => {
    const scan = await scanFileList(
      fileList([
        fileAt("app/sub/.gitignore", "*.ts"),
        fileAt("app/sub/a.ts"),
        fileAt("app/b.ts"),
      ]),
    );
    expect(paths(scan)).toEqual(["b.ts", "sub/.gitignore"]);
  });

  it("skips files over the binary size limit", async () => {
    const scan = await scanFileList(
      fileList([
        fileAt("app/ok.bin", MAX_IMPORTED_BINARY_BYTES),
        fileAt("app/big.bin", MAX_IMPORTED_BINARY_BYTES + 1),
      ]),
    );
    expect(paths(scan)).toEqual(["ok.bin"]);
    expect(scan.skipped.tooLarge).toBe(1);
  });

  it("stops at the file-count cap", async () => {
    const files = Array.from({ length: MAX_IMPORTED_FILES + 3 }, (_, i) =>
      fileAt(`app/f${i}.txt`),
    );
    const scan = await scanFileList(fileList(files));
    expect(scan.files).toHaveLength(MAX_IMPORTED_FILES);
    expect(scan.skipped.overLimit).toBe(3);
  });

  it("names an empty pick 'folder'", async () => {
    expect(await scanFileList(fileList([]))).toEqual({
      rootName: "folder",
      files: [],
      skipped: noSkips,
    });
  });

  it("ignores every name on the always-ignored list", () => {
    for (const name of ["node_modules", ".git", ".next", "coverage"]) {
      expect(ALWAYS_IGNORED.has(name)).toBe(true);
    }
  });
});

/** A fake FileSystemDirectoryHandle tree: strings are files, objects folders. */
type Tree = { [name: string]: string | Tree };

const handleFor = (name: string, tree: Tree): FileSystemDirectoryHandle =>
  ({
    kind: "directory",
    name,
    async *entries() {
      for (const [child, value] of Object.entries(tree)) {
        yield [
          child,
          typeof value === "string"
            ? {
                kind: "file",
                name: child,
                getFile: async () => new File([value], child),
              }
            : handleFor(child, value),
        ];
      }
    },
  }) as unknown as FileSystemDirectoryHandle;

const entryFor = (name: string, tree: Tree): FileSystemDirectoryEntry =>
  ({
    isDirectory: true,
    name,
    createReader: () => {
      let done = false;
      return {
        readEntries: (resolve: (entries: FileSystemEntry[]) => void) => {
          const batch = done
            ? []
            : Object.entries(tree).map(([child, value]) =>
                typeof value === "string"
                  ? ({
                      isDirectory: false,
                      name: child,
                      file: (ok: (file: File) => void) =>
                        ok(new File([value], child)),
                    } as unknown as FileSystemEntry)
                  : entryFor(child, value),
              );
          done = true;
          resolve(batch);
        },
      };
    },
  }) as unknown as FileSystemDirectoryEntry;

const TREE: Tree = {
  ".gitignore": "*.log\n",
  "package.json": "{}",
  "error.log": "boom",
  src: { "main.ts": "x", "debug.log": "y", lib: { "a.ts": "z" } },
  node_modules: { left: { "index.js": "x" } },
  build: { "out.js": "x" },
};

describe.each([
  ["scanHandle", () => scanHandle(handleFor("proj", TREE))],
  ["scanEntry", () => scanEntry(entryFor("proj", TREE))],
])("%s", (_, scan) => {
  it("walks the tree, pruning ignored folders", async () => {
    const result = await scan();
    expect(result.rootName).toBe("proj");
    expect(paths(result)).toEqual([
      ".gitignore",
      "package.json",
      "src/lib/a.ts",
      "src/main.ts",
    ]);
    // node_modules and build count once each, as pruned folders.
    expect(result.skipped).toEqual({
      ignored: 4,
      ignoredNames: ["node_modules", "build"],
      tooLarge: 0,
      overLimit: 0,
    });
  });
});

describe("scanHandle", () => {
  it("stops when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      scanHandle(handleFor("proj", TREE), controller.signal),
    ).rejects.toThrow();
  });
});

describe("describeImport", () => {
  it("says how many files came in", () => {
    expect(describeImport(1, noSkips)).toBe("Imported 1 file");
    expect(describeImport(1234, noSkips)).toBe("Imported 1,234 files");
  });

  it("lists up to three skipped names and the other reasons", () => {
    expect(
      describeImport(214, {
        ignored: 1203,
        ignoredNames: ["node_modules", ".git", "dist", ".next"],
        tooLarge: 2,
        overLimit: 0,
      }),
    ).toBe(
      "Imported 214 files · skipped 1,205 (node_modules, .git, dist, large files)",
    );
  });

  it("names .gitignore when only it skipped files", () => {
    expect(describeImport(3, { ...noSkips, ignored: 2, overLimit: 1 })).toBe(
      "Imported 3 files · skipped 3 (.gitignore, over the limit)",
    );
  });
});

describe("describeDropped", () => {
  it("is undefined when only ignored files were skipped", () => {
    expect(
      describeDropped({ ...noSkips, ignored: 50, ignoredNames: ["dist"] }),
    ).toBeUndefined();
  });

  it("notes files dropped by size or count", () => {
    expect(describeDropped({ ...noSkips, tooLarge: 1, overLimit: 1200 })).toBe(
      "Skipped files: 1 too large to import, 1,200 past the import limit.",
    );
  });
});

describe("detectStack", () => {
  const pkg = (deps: object) => ({
    path: "package.json",
    file: new File([JSON.stringify(deps)], "package.json"),
  });
  const index = { path: "index.html", file: new File(["<p>"], "index.html") };

  it("reads package.json dependencies in priority order", async () => {
    expect(
      await detectStack([pkg({ dependencies: { next: "1", react: "1" } })]),
    ).toBe("nextjs");
    expect(await detectStack([pkg({ devDependencies: { vite: "1" } })])).toBe(
      "vite-react",
    );
    expect(await detectStack([pkg({ dependencies: { express: "1" } })])).toBe(
      "express",
    );
  });

  it("falls back to a root index.html, even past broken JSON", async () => {
    const broken = {
      path: "package.json",
      file: new File(["{oops"], "package.json"),
    };
    expect(await detectStack([broken, index])).toBe("static");
    expect(
      await detectStack([{ path: "public/index.html", file: index.file }]),
    ).toBeUndefined();
    expect(await detectStack([])).toBeUndefined();
  });
});
