import { describe, expect, it } from "vitest";

import { firstIgnoredSegment, scanFileList, scanHandle } from "./scan";

/** A folder on disk with these files, by path. */
const fakeDirectory = (
  name: string,
  files: Record<string, string>,
): FileSystemDirectoryHandle => {
  const folders = new Set<string>();
  const entries: [string, unknown][] = [];
  for (const [path, text] of Object.entries(files)) {
    const [first, ...rest] = path.split("/");
    if (rest.length === 0) {
      const file = new File([text], first);
      entries.push([first, { kind: "file", getFile: async () => file }]);
    } else if (!folders.has(first)) {
      folders.add(first);
      const inside = Object.entries(files)
        .filter(([other]) => other.startsWith(`${first}/`))
        .map(([other, content]) => [other.slice(first.length + 1), content]);
      entries.push([first, fakeDirectory(first, Object.fromEntries(inside))]);
    }
  }
  return {
    kind: "directory",
    name,
    entries: async function* () {
      yield* entries;
    },
  } as unknown as FileSystemDirectoryHandle;
};

describe("firstIgnoredSegment", () => {
  const none = () => false;

  it("finds an always-ignored folder at any depth", () => {
    expect(firstIgnoredSegment(["src", "node_modules", "x.js"], none)).toBe(1);
    expect(firstIgnoredSegment(["dist", "a.js"], none)).toBe(0);
  });

  it("asks the gitignore matcher, treating inner segments as folders", () => {
    const calls: [string, boolean][] = [];
    const matcher = (path: string, isDir: boolean) => {
      calls.push([path, isDir]);
      return path === "logs";
    };
    expect(firstIgnoredSegment(["logs", "a.log"], matcher)).toBe(0);
    expect(calls[0]).toEqual(["logs", true]);
  });

  it("returns -1 when nothing is ignored", () => {
    expect(firstIgnoredSegment(["src", "a.ts"], none)).toBe(-1);
  });
});

describe("nested .gitignore files", () => {
  const files = {
    ".gitignore": "*.log\n",
    "a.log": "",
    "out.txt": "",
    "web/.gitignore": "/out.txt\ngenerated/\n!keep.log\n",
    "web/keep.log": "",
    "web/out.txt": "",
    "web/src/out.txt": "",
    "web/src/generated/x.ts": "",
    "web/node_modules/p/.gitignore": "*",
  };
  const kept = [
    ".gitignore",
    "out.txt",
    "web/.gitignore",
    "web/keep.log",
    "web/src/out.txt",
  ];

  it("count for their own folder, over the ones above", async () => {
    const { files: found } = await scanHandle(fakeDirectory("app", files));
    expect(found.map(({ path }) => path).sort()).toEqual(kept);
  });

  it("count the same in a flat list of files", async () => {
    const list = Object.entries(files).map(([path, text]) =>
      Object.assign(new File([text], path.split("/").at(-1)!), {
        webkitRelativePath: `app/${path}`,
      }),
    );
    const { files: found } = await scanFileList(list as unknown as FileList);
    expect(found.map(({ path }) => path).sort()).toEqual(kept);
  });
});
