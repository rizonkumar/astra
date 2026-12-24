import { beforeEach, describe, expect, it } from "vitest";

import { MAX_FILE_BYTES } from "@/features/projects/lib/file-limits";

import {
  draftOfOffer,
  dropExtras,
  moveExtras,
  offerExtras,
  patchOffer,
  useExtraFiles,
} from "../store/use-extra-files";
import { EMPTY_DRAFT } from "./drafts";
import {
  describeExtras,
  freeName,
  isReadable,
  MAX_EXTRA_FILES,
  mentionFiles,
  mentionLine,
  planExtras,
  readFolder,
  unmentionFiles,
} from "./extra-files";

const file = (name: string, size = 10, type = "") => ({
  id: name + size,
  file: { name, size, type },
});

describe("the folder", () => {
  it("is tidied, and empty means the top level", () => {
    expect(readFolder(" ./docs//img/ ")).toEqual({
      path: "docs/img",
      problem: null,
    });
    expect(readFolder("a\\b").path).toBe("a/b");
    expect(readFolder("  ")).toEqual({ path: "", problem: null });
  });

  it("can't leave the project or be one that is never kept", () => {
    for (const typed of ["../up", "docs/..", ".git/hooks", "node_modules"]) {
      expect(readFolder(typed).problem).toBeTruthy();
    }
  });
});

describe("where files go", () => {
  it("never uses a taken name, whatever its case", () => {
    const plan = planExtras(
      [file("Photo.png", 1), file("photo.png", 2), file("notes", 3)],
      "docs",
      ["photo.png", "photo-2.PNG", "notes"],
    );
    expect(plan.adds.map(({ path, renamed }) => [path, renamed])).toEqual([
      ["docs/Photo-3.png", true],
      ["docs/photo-4.png", true],
      ["docs/notes-2", true],
    ]);
  });

  it("keeps the dot of a dotfile at the front", () => {
    expect(freeName(".gitignore", new Set([".gitignore"]))).toBe(
      ".gitignore-2",
    );
  });

  it("leaves out secrets, big files and names that can't be used", () => {
    const files = [
      file(".env.local"),
      file("server.pem"),
      file("video.mp4", MAX_FILE_BYTES + 1),
      file("a/b.txt"),
      file(""),
      file("ok.txt"),
    ];
    const plan = planExtras(files, "", []);
    expect(plan.adds.map(({ path }) => path)).toEqual(["ok.txt"]);
    expect(plan.refused.size).toBe(5);
  });

  it("knows what the agent can read", () => {
    expect(isReadable(file("a.ts").file)).toBe(true);
    expect(isReadable(file("a.png", 10, "image/png").file)).toBe(true);
    expect(isReadable(file("a.pdf").file)).toBe(false);
    expect(isReadable(file("a.csv", 900_000).file)).toBe(false);
  });
});

describe("what is said beforehand", () => {
  const base = {
    count: 3,
    folder: "attachments",
    isNew: true,
    room: 8,
    unreadable: 0,
    onBranch: false,
  };

  it("names the folder and how the files are mentioned", () => {
    expect(describeExtras(base)).toBe(
      "Adds 3 files to attachments/ (a new folder). Files already there stay as they are. They go with this message as context.",
    );
    expect(describeExtras({ ...base, room: 2 })).toContain(
      "2 go with this message as context, the other one is mentioned in its text.",
    );
    expect(describeExtras({ ...base, room: 0 })).toContain(
      "only mentioned in its text",
    );
  });

  it("says what a branch means, and what can't be read", () => {
    expect(describeExtras({ ...base, onBranch: true })).toContain(
      "they stay if you discard the branch",
    );
    expect(describeExtras({ ...base, unreadable: 1 })).toContain(
      "1 of them is there",
    );
    expect(describeExtras({ ...base, unreadable: 3 })).toContain(
      "they are there",
    );
    expect(describeExtras({ ...base, count: 1, unreadable: 1 })).toContain(
      "this one is there",
    );
  });
});

describe("the message", () => {
  const paths = ["f/a.txt", "f/b.txt", "f/c.txt"];
  const draft = { ...EMPTY_DRAFT, text: "Look at these", paths: ["x.ts"] };

  it("takes the files in and gives them back, keeping later typing", () => {
    const line = mentionLine(paths.slice(2), "f");
    const added = mentionFiles(draft, paths, 2, line);
    expect(added.paths).toEqual(["x.ts", "f/a.txt", "f/b.txt"]);
    expect(added.text).toBe("Look at these\n\nAlso in the project: `f/c.txt`");
    const typed = { ...added, text: `${added.text}\nand more` };
    expect(unmentionFiles(typed, paths, line)).toMatchObject({
      paths: ["x.ts"],
      text: "Look at these\n\nand more",
    });
    expect(unmentionFiles(added, paths, line)).toEqual(draft);
  });

  it("points to the folder instead of a long list", () => {
    const many = Array.from({ length: 30 }, (_, n) => `f/${n}.txt`);
    expect(mentionLine(many, "f")).toBe("30 more files are at `f/`.");
    expect(mentionLine([], "f")).toBe("");
  });
});

describe("the offer", () => {
  const extra = (id: string) => ({ id, file: new File(["x"], `${id}.txt`) });
  const offers = () => useExtraFiles.getState().offers;
  beforeEach(() => useExtraFiles.setState({ offers: {} }));

  it("follows its draft to another thread", () => {
    offerExtras("new:p", [extra("a")]);
    const { id } = offers()["new:p"];
    moveExtras("new:p", "thread");
    expect(draftOfOffer(id)).toBe("thread");
    offerExtras("new:p", [extra("b")]);
    moveExtras("new:p", "thread");
    expect(offers().thread.files.map((file) => file.id)).toEqual(["a", "b"]);
    expect(Object.keys(offers())).toEqual(["thread"]);
  });

  it("goes when its last file goes, and holds so many", () => {
    offerExtras("d", [extra("a")]);
    const { id } = offers().d;
    patchOffer(id, (offer) => ({ ...offer, files: [] }));
    expect(offers()).toEqual({});
    patchOffer(id, (offer) => ({ ...offer, files: [extra("a")] }));
    expect(offers()).toEqual({});
    const many = Array.from({ length: MAX_EXTRA_FILES + 3 }, (_, n) =>
      extra(`${n}`),
    );
    expect(offerExtras("d", many)).toBe(3);
    dropExtras("d");
    expect(offers()).toEqual({});
  });
});
