import type { ConvexReactClient } from "convex/react";
import { describe, expect, it, vi } from "vitest";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { isSafePath } from "./disk";
import { FolderSyncEngine, toFlintMap } from "./engine";
import { textKey } from "./hash";

const doc = (
  id: string,
  name: string,
  type: "file" | "folder",
  parentId?: string,
  content = "",
  updatedAt = 1,
) =>
  ({
    _id: id,
    name,
    type,
    parentId,
    content,
    updatedAt,
  }) as unknown as Doc<"files">;

describe("toFlintMap", () => {
  it("keys files by path and leaves out orphans and cycles", () => {
    const map = toFlintMap([
      doc("d", "src", "folder"),
      doc("f", "a.ts", "file", "d", "hi"),
      doc("o", "lost.ts", "file", "gone"),
      doc("c1", "x", "folder", "c2"),
      doc("c2", "y", "folder", "c1"),
      doc("c3", "z.ts", "file", "c1"),
    ]);
    expect([...map.keys()]).toEqual(["src/a.ts"]);
    expect(map.get("src/a.ts")?.key).toBe(textKey("hi"));
  });

  it("leaves out files whose path sync must not touch", () => {
    const map = toFlintMap([
      doc("d", "..", "folder"),
      doc("f", "evil.ts", "file", "d"),
      doc("g", "ok.ts", "file"),
    ]);
    expect([...map.keys()]).toEqual(["ok.ts"]);
  });

  it("reuses a cached key while the file is unchanged", () => {
    const cache = new Map();
    toFlintMap([doc("f", "a.ts", "file", undefined, "one", 1)], cache);
    // Same updatedAt but different content: only a cache hit keeps the old key.
    const same = toFlintMap(
      [doc("f", "a.ts", "file", undefined, "two", 1)],
      cache,
    );
    expect(same.get("a.ts")?.key).toBe(textKey("one"));
    const changed = toFlintMap(
      [doc("f", "a.ts", "file", undefined, "two", 2)],
      cache,
    );
    expect(changed.get("a.ts")?.key).toBe(textKey("two"));
  });

  it("drops cache entries for deleted files", () => {
    const cache = new Map();
    toFlintMap([doc("f", "a.ts", "file")], cache);
    toFlintMap([], cache);
    expect(cache.size).toBe(0);
  });
});

describe("isSafePath", () => {
  it("accepts nested relative paths", () => {
    expect(isSafePath("src/a.ts")).toBe(true);
  });

  it("rejects empty, dot, backslash and NUL segments", () => {
    for (const path of ["", "a//b", "./a", "a/../b", "..", "a\\b", "a\0b"]) {
      expect(isSafePath(path)).toBe(false);
    }
  });
});

describe("FolderSyncEngine.resolve", () => {
  it("settles a conflict once when resolved twice from opposite sides", async () => {
    const engine = new FolderSyncEngine("p" as never, {} as ConvexReactClient);
    const internals = engine as unknown as {
      record: unknown;
      conflicts: Map<string, unknown>;
      flint: Map<string, unknown>;
      pushFile: (...args: unknown[]) => Promise<void>;
      pullFiles: (...args: unknown[]) => Promise<void>;
      save: () => Promise<void>;
    };
    internals.record = { handle: {}, snapshot: {} };
    internals.conflicts.set("a.ts", { path: "a.ts", reason: "both-changed" });
    internals.flint.set("a.ts", { key: "k" });
    const push = vi.fn().mockResolvedValue(undefined);
    const pull = vi.fn().mockResolvedValue(undefined);
    internals.pushFile = push;
    internals.pullFiles = pull;
    internals.save = vi.fn().mockResolvedValue(undefined);

    await Promise.all([
      engine.resolve("a.ts", "flint"),
      engine.resolve("a.ts", "disk"),
    ]);

    expect(push).toHaveBeenCalledTimes(1);
    expect(pull).not.toHaveBeenCalled();
    expect(internals.conflicts.size).toBe(0);
  });
});

/** A folder on a disk that ignores case, like most on macOS and Windows. */
const fakeFolder = (files: Record<string, string>) => {
  let clock = 1;
  const disk = new Map(
    Object.entries(files).map(([name, text]) => [
      name.toLowerCase(),
      { name, text, mtime: clock++ },
    ]),
  );
  const notFound = () => new DOMException("gone", "NotFoundError");
  const fileHandle = (key: string) => ({
    kind: "file",
    getFile: async () => {
      const { name, text, mtime } = disk.get(key)!;
      return new File([text], name, { lastModified: mtime });
    },
    createWritable: async () => ({
      write: async (text: string) => void (disk.get(key)!.text = text),
      close: async () => void (disk.get(key)!.mtime = clock++),
    }),
  });
  const handle = {
    getFileHandle: async (name: string, { create = false } = {}) => {
      const key = name.toLowerCase();
      if (!disk.has(key)) {
        if (!create) throw notFound();
        disk.set(key, { name, text: "", mtime: clock++ });
      }
      return fileHandle(key);
    },
    removeEntry: async (name: string) => {
      if (!disk.delete(name.toLowerCase())) throw notFound();
    },
    entries: async function* () {
      for (const [key, { name }] of [...disk]) yield [name, fileHandle(key)];
    },
  };
  return {
    handle,
    touch: (name: string, text: string) =>
      disk.set(name.toLowerCase(), { name, text, mtime: clock++ }),
    files: () =>
      Object.fromEntries([...disk.values()].map((f) => [f.name, f.text])),
  };
};

const connected = (files: Record<string, string>) => {
  const folder = fakeFolder(files);
  const mutation = vi.fn().mockResolvedValue(undefined);
  const engine = new FolderSyncEngine(
    "p" as never,
    { mutation } as unknown as ConvexReactClient,
  );
  const internals = engine as unknown as {
    record: { snapshot: Record<string, unknown> };
    permission: PermissionState;
    queue: Promise<void>;
    save: () => Promise<void>;
    pushChanges: () => Promise<void>;
    conflicts: Map<string, unknown>;
  };
  internals.record = {
    handle: folder.handle,
    enabled: true,
    snapshot: {},
  } as never;
  internals.permission = "granted";
  internals.save = async () => undefined;
  return { engine, internals, folder, mutation };
};

describe("syncing with a folder", () => {
  it("pulls the folder once Flint's files are here, if asked before", async () => {
    const { engine, internals, mutation } = connected({ "disk.ts": "1" });
    await engine.pullNow();
    expect(mutation).not.toHaveBeenCalled();
    engine.setFlintFiles([]);
    await internals.queue;
    expect(mutation.mock.calls[0][1]).toMatchObject({
      entries: [{ path: "disk.ts", content: "1" }],
    });
  });

  it("keeps a file whose name only changes case", async () => {
    const { engine, internals, folder, mutation } = connected({
      "App.tsx": "x",
    });
    engine.setFlintFiles([doc("f", "App.tsx", "file", undefined, "x")]);
    await engine.pullNow();
    engine.setFlintFiles([doc("f", "app.tsx", "file", undefined, "x", 2)]);
    engine.cancelPendingPush();
    await internals.pushChanges();
    expect(folder.files()).toEqual({ "app.tsx": "x" });
    await engine.pullNow();
    expect(folder.files()).toEqual({ "app.tsx": "x" });
    expect(mutation).not.toHaveBeenCalled();
  });

  it("doesn't take a byte order mark for a change", async () => {
    const { engine, internals } = connected({ "a.cs": "\uFEFFx" });
    // As a pull from GitHub leaves it.
    engine.setFlintFiles([doc("f", "a.cs", "file", undefined, "\uFEFFx")]);
    engine.cancelPendingPush();
    await engine.pullNow();
    expect(internals.conflicts.size).toBe(0);
    expect(internals.record.snapshot).toHaveProperty("a\\.cs");
  });

  it("keeps the byte order mark a file on disk starts with", async () => {
    const { engine, internals, folder } = connected({ "a.cs": "\uFEFFx" });
    engine.setFlintFiles([doc("f", "a.cs", "file", undefined, "x")]);
    await engine.pullNow();
    engine.setFlintFiles([doc("f", "a.cs", "file", undefined, "y", 2)]);
    engine.cancelPendingPush();
    await internals.pushChanges();
    expect(folder.files()).toEqual({ "a.cs": "\uFEFFy" });
    await engine.pullNow();
    expect(internals.conflicts.size).toBe(0);
  });

  it("still sees edits on disk after one that changed nothing", async () => {
    const { engine, folder, mutation } = connected({ "a.ts": "x" });
    engine.setFlintFiles([doc("f", "a.ts", "file", undefined, "x")]);
    engine.cancelPendingPush();
    await engine.pullNow();
    folder.touch("a.ts", "x");
    await engine.pullNow();
    folder.touch("a.ts", "y");
    await engine.pullNow();
    expect(mutation.mock.lastCall?.[1]).toMatchObject({
      entries: [{ path: "a.ts", content: "y" }],
    });
  });

  /** Edits the file on disk while an earlier write of the same sync runs. */
  const editDuringPush = (
    { folder }: ReturnType<typeof connected>,
    first: string,
    name: string,
    text: string,
  ) => {
    const { getFileHandle } = folder.handle;
    folder.handle.getFileHandle = async (path, options) => {
      if (path === first && options?.create) folder.touch(name, text);
      return getFileHandle(path, options);
    };
  };

  it("doesn't overwrite or delete what was edited on disk meanwhile", async () => {
    const setup = connected({ "a.ts": "1", "b.ts": "1", "c.ts": "1" });
    const { engine, internals, folder } = setup;
    const flint = (a: string, b: string, at: number) => [
      doc("a", "a.ts", "file", undefined, a, at),
      doc("b", "b.ts", "file", undefined, b, at),
    ];
    engine.setFlintFiles([
      ...flint("1", "1", 1),
      doc("c", "c.ts", "file", undefined, "1"),
    ]);
    await engine.pullNow();
    engine.setFlintFiles([
      ...flint("2", "2", 2),
      doc("c", "c.ts", "file", undefined, "1"),
    ]);
    engine.cancelPendingPush();
    editDuringPush(setup, "a.ts", "b.ts", "mine");
    await internals.pushChanges();
    expect(folder.files()).toEqual({
      "a.ts": "2",
      "b.ts": "mine",
      "c.ts": "1",
    });
    expect([...internals.conflicts.values()]).toMatchObject([
      { path: "b.ts", flintText: "2", diskText: "mine" },
    ]);
  });

  it("leaves alone, on both sides, what a folder's own .gitignore lists", async () => {
    const { engine, internals, folder, mutation } = connected({});
    const file = (name: string, text: string) => ({
      kind: "file",
      getFile: async () => new File([text], name, { lastModified: 1 }),
    });
    const web = {
      kind: "directory",
      entries: async function* () {
        yield ["made.ts", file("made.ts", "disk")];
        yield [".gitignore", file(".gitignore", "made.ts")];
      },
    };
    Object.assign(folder.handle, {
      entries: async function* () {
        yield ["web", web];
      },
    });
    // Synced before its rule was there or was followed.
    Object.assign(internals.record.snapshot, {
      "web/made.ts": { flint: textKey("flint"), mtime: 1, size: 4 },
    });
    engine.setFlintFiles([
      doc("d", "web", "folder"),
      doc("m", "made.ts", "file", "d", "flint"),
      doc("i", ".gitignore", "file", "d", "made.ts"),
    ]);
    engine.cancelPendingPush();
    await engine.pullNow();
    expect(mutation).not.toHaveBeenCalled();
    expect(internals.conflicts.size).toBe(0);
    expect(Object.keys(internals.record.snapshot)).toEqual(["web/.gitignore"]);
  });

  it("says what it pulls onto, and keeps a skipped file as changed", async () => {
    const { engine, internals, folder, mutation } = connected({ "a.ts": "x" });
    engine.setFlintFiles([doc("f", "a.ts", "file", undefined, "x")]);
    engine.cancelPendingPush();
    await engine.pullNow();
    folder.touch("a.ts", "disk");
    mutation.mockResolvedValue({ skipped: ["a.ts"] });
    const before = internals.record.snapshot["a.ts"];
    await engine.pullNow();
    expect(mutation.mock.lastCall?.[1]).toMatchObject({
      expected: [{ path: "a.ts", key: textKey("x") }],
    });
    expect(internals.record.snapshot["a.ts"]).toBe(before);
  });

  it("forgets Flint's files with the folder", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const { engine } = connected({});
    engine.setFlintFiles([doc("f", "a.ts", "file", undefined, "x")]);
    engine.cancelPendingPush();
    await engine.disconnect();
    const internals = engine as unknown as {
      hasFlintFiles: boolean;
      flint: Map<string, unknown>;
    };
    expect(internals.hasFlintFiles).toBe(false);
    expect(internals.flint.size).toBe(0);
    vi.unstubAllGlobals();
  });
});
