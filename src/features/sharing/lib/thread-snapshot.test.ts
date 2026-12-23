import { describe, expect, it } from "vitest";

import { createRedactor } from "./redact";
import {
  branchChanges,
  buildSnapshot,
  isSettled,
  SNAPSHOT_LIMITS,
  toSharedFile,
  toSharedWork,
  type SourceMessage,
} from "./thread-snapshot";

const redact = createRedactor({
  variables: [{ name: "KEY", value: "s3cret-value" }],
  values: [],
});

const message = (fields: Partial<SourceMessage> = {}): SourceMessage => ({
  id: "m1" as SourceMessage["id"],
  at: 1,
  completedAt: null,
  userId: null,
  role: "assistant",
  content: "Done",
  status: "completed",
  errorCode: null,
  error: null,
  modelId: null,
  switched: false,
  attachments: 0,
  plan: [],
  proposal: null,
  work: [],
  helpers: [],
  ...fields,
});

const build = (messages: SourceMessage[], limits = SNAPSHOT_LIMITS) =>
  buildSnapshot({ title: "T", messages, changes: [], redact, limits });

const work = (fields: Partial<SourceMessage["work"][number]>) =>
  toSharedWork(
    {
      tool: "readFiles",
      summary: "",
      failed: false,
      paths: null,
      mcpTool: null,
      ...fields,
    },
    redact,
  );

describe("buildSnapshot", () => {
  it("copies only the fields it knows", () => {
    const extra = { secretField: "CANARY", usage: { costUsd: "CANARY" } };
    const { turns } = build([
      {
        ...message({
          plan: [{ title: "Step", status: "done", ...extra } as never],
          proposal: {
            title: "Plan",
            steps: [{ title: "One", ...extra } as never],
            files: [
              { path: "a.ts", change: "edit", ...extra } as never,
              { path: ".env", change: "edit" },
            ],
            ...extra,
          } as never,
          work: [
            {
              tool: "readFiles",
              summary: "CANARY",
              failed: false,
              paths: ["a.ts"],
              mcpTool: null,
              ...extra,
            } as never,
          ],
        }),
        ...extra,
      } as SourceMessage,
    ]);
    expect(turns).toEqual([
      {
        order: 0,
        turn: {
          role: "assistant",
          text: "Done",
          outcome: "completed",
          plan: [{ title: "Step", status: "done" }],
          proposal: {
            title: "Plan",
            steps: [{ title: "One" }],
            files: [{ path: "a.ts", change: "edit" }],
          },
          work: [{ kind: "read", label: "Read", detail: "a.ts" }],
          files: [],
        },
      },
    ]);
  });

  it("redacts errors and says how a reply ended", () => {
    const [failed, stopped] = build([
      message({ status: "failed", error: "Bad key s3cret-value" }),
      message({ status: "cancelled" }),
    ]).turns.map(({ turn }) => turn);
    expect(failed).toMatchObject({
      outcome: "failed",
      error: "Bad key [redacted]",
    });
    expect(stopped).toMatchObject({ outcome: "stopped" });
  });

  it("loads no pictures from elsewhere, but leaves code alone", () => {
    const text = (content: string) => build([message({ content })]).turns[0];
    expect(text("a ![chart](https://x.io/a.png)")).toMatchObject({
      turn: { text: "a (Image: chart)" },
    });
    expect(text("![a][b]")).toMatchObject({ turn: { text: "\\![a][b]" } });
    expect(text("```md\n![a](b)\n```")).toMatchObject({
      turn: { text: "```md\n![a](b)\n```" },
    });
  });

  it("stops at its limits and says so", () => {
    const many = Array.from({ length: 5 }, () => message());
    expect(build(many)).toMatchObject({ truncated: false });
    const cut = build(many, { ...SNAPSHOT_LIMITS, turns: 3 });
    expect(cut.turns).toHaveLength(3);
    expect(cut.truncated).toBe(true);
  });

  it("lists files past the limit without their diffs, and no secret ones", () => {
    const change = { messageId: "m1", before: null };
    const { turns, diffs } = buildSnapshot({
      title: "T",
      messages: [message()],
      changes: [
        { ...change, path: "b.ts", after: "b" },
        { ...change, path: ".env", after: "A=1" },
        { ...change, path: ".ssh/config", after: "A" },
      ],
      redact,
      limits: { ...SNAPSHOT_LIMITS, diffChars: 1 },
    });
    expect(turns[0].turn).toMatchObject({
      files: [{ path: "b.ts", diff: "large" }],
    });
    expect(diffs).toEqual([]);
  });
});

describe("isSettled", () => {
  it("takes what was finished when the snapshot started", () => {
    expect(isSettled(message({ completedAt: 5 }), 10)).toBe(true);
    expect(isSettled(message({ completedAt: 11 }), 10)).toBe(false);
    expect(isSettled(message({ at: 11 }), 10)).toBe(false);
    expect(isSettled(message({ status: "processing" }), 10)).toBe(false);
  });
});

describe("toSharedWork", () => {
  it("shows what was done, never a secret file or an unknown tool", () => {
    expect(work({ paths: ["a.ts", ".env"] })).toEqual({
      kind: "read",
      label: "Read",
      detail: "a.ts",
    });
    expect(work({ paths: [".env"], summary: "Read .env" })).toBeNull();
    expect(work({ tool: "toString", summary: "x y" })).toBeNull();
    expect(
      work({
        tool: "runCommand",
        summary: "Ran curl -H s3cret-value",
        failed: true,
      }),
    ).toEqual({
      kind: "command",
      label: "Ran",
      detail: "curl -H [redacted]",
      failed: true,
    });
  });
});

describe("toSharedFile", () => {
  const file = (before: string | null, after?: string | null) =>
    toSharedFile({ messageId: "m", path: "a", before, after }, 0, redact);

  it("says why there is no diff", () => {
    expect(file("a").file.diff).toBe("missing");
    expect(file("x".repeat(400_000), "y").file.diff).toBe("large");
    expect(file("k = s3cret-value", "k = [redacted]").file.diff).toBe("hidden");
  });

  it("numbers hunks and cuts long diffs", () => {
    const lines = Array.from({ length: 40 }, (_, i) => `l${i}`);
    const changed = lines.with(30, "new");
    const { diff } = file(lines.join("\n"), changed.join("\n"));
    expect(diff?.hunks).toHaveLength(1);
    const [hunk] = diff!.hunks;
    expect(hunk.lines[0]).toBe(` l${hunk.newStart - 1}`);
    expect(hunk.oldStart).toBe(hunk.newStart);

    const long = file(null, Array(700).fill("a").join("\n"));
    expect(long.diff?.hiddenLines).toBe(100);
    expect(long.file).toMatchObject({ kind: "added", added: 700 });
  });
});

describe("branchChanges", () => {
  const id = (name: string) => name as SourceMessage["id"];
  const state = (content: string) => ({
    kind: "file" as const,
    content,
    agentContent: undefined,
    baseExisted: true,
    baseContent: "main",
  });

  it("gives each run its own change of a file", () => {
    expect(
      branchChanges(
        [
          { messageId: id("m1"), path: "a", prev: null },
          { messageId: id("m2"), path: "a", prev: state("first") },
        ],
        [{ path: "a", ...state("second") }],
      ),
    ).toEqual([
      { messageId: "m1", path: "a", before: "main", after: "first" },
      { messageId: "m2", path: "a", before: "first", after: "second" },
    ]);
  });

  it("knows new and deleted files", () => {
    const base = { agentContent: undefined, baseContent: undefined };
    expect(
      branchChanges(
        [
          { messageId: id("m1"), path: "new", prev: null },
          { messageId: id("m1"), path: "old", prev: null },
          { messageId: id("m1"), path: "gone", prev: null },
        ],
        [
          {
            path: "new",
            kind: "file",
            content: "n",
            baseExisted: false,
            ...base,
          },
          {
            path: "old",
            kind: "deleted",
            content: undefined,
            baseExisted: true,
            ...base,
            baseContent: "o",
          },
        ],
      ),
    ).toEqual([
      { messageId: "m1", path: "new", before: null, after: "n" },
      { messageId: "m1", path: "old", before: "o", after: null },
    ]);
  });
});
