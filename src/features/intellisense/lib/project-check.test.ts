import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Problem } from "@/features/projects/components/panel/problems";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  describeProjectCheck,
  NO_CHECK,
  ProjectChecker,
  toProblems,
  type ProjectCheck,
} from "./project-check";
import type { TsDiagnostic } from "./protocol";

const diagnostic = (message: string, code = 2322): TsDiagnostic => ({
  from: 0,
  to: 1,
  line: 3,
  column: 7,
  severity: "error",
  message,
  code,
});

/** A service in which a file has an error for every "bad" in its text. */
const setup = (files: Record<string, string>) => {
  const texts = new Map(Object.entries(files));
  const listeners = new Set<() => void>();
  const asked: string[] = [];
  let broken = false;
  let loaded = true;
  let coming = false;
  let onAsk: ((path: string) => void) | null = null;
  const seen: ProjectCheck[] = [];
  let problems: ReadonlyMap<string, Problem[]> = new Map();
  const session = {
    hasProject: true,
    branchId: null as Id<"branches"> | null,
    allPaths: () => [...texts.keys()],
    textOf: (path: string) => texts.get(path) ?? null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    call: (async (_method: string, path: string) => {
      asked.push(path);
      if (broken) throw new Error("gone");
      const count = (texts.get(path) ?? "").split("bad").length - 1;
      onAsk?.(path);
      return Array.from({ length: count }, (_, i) => diagnostic(`bad ${i}`));
    }) as never,
  };
  const checker = new ProjectChecker(session, {
    branchId: null,
    typesLoaded: () => loaded,
    typesComing: () => coming,
    publish: (state, found) => {
      seen.push(state);
      problems = found;
    },
  });
  const notify = () => listeners.forEach((listener) => listener());
  return {
    checker,
    session,
    asked,
    seen,
    listeners,
    state: () => seen.at(-1)!,
    withProblems: () =>
      [...problems].flatMap(([path, list]) => (list.length ? [path] : [])),
    edit: (path: string, text: string | null) => {
      if (text === null) texts.delete(path);
      else texts.set(path, text);
      notify();
    },
    setTypes: (next: { loaded?: boolean; coming?: boolean }) => {
      loaded = next.loaded ?? loaded;
      coming = next.coming ?? coming;
      if (next.loaded) notify();
    },
    breakDown: () => (broken = true),
    onAsk: (run: typeof onAsk) => (onAsk = run),
  };
};

const many = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `f${String(i).padStart(3, "0")}.ts`,
      "",
    ]),
  );

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const settle = (ms = 5_000) => vi.advanceTimersByTimeAsync(ms);

describe("ProjectChecker", () => {
  it("does nothing until asked, then checks every code file", async () => {
    const { checker, asked, state, withProblems, seen } = setup({
      "b.ts": "bad",
      "a.tsx": "",
      "data.json": "bad",
    });
    await settle();
    expect(seen).toEqual([]);
    void checker.start();
    await settle();
    expect(asked).toEqual(["a.tsx", "b.ts"]);
    expect(state()).toEqual({
      status: "done",
      checked: 2,
      total: 2,
      unanswered: 0,
      typed: true,
      outdated: false,
    });
    expect(withProblems()).toEqual(["b.ts"]);
  });

  it("asks for one file at a time and waits while someone types", async () => {
    const { checker, asked, edit, onAsk, state } = setup(many(3));
    onAsk((path) => path === "f000.ts" && edit("f002.ts", "typed"));
    void checker.start();
    await settle(300);
    expect(asked).toEqual(["f000.ts"]);
    expect(state().status).toBe("checking");
    await settle(400);
    expect(asked).toHaveLength(3);
    expect(state()).toMatchObject({ status: "done", outdated: true });
  });

  it("waits for the branch's files", async () => {
    const { checker, session, state } = setup(many(1));
    session.branchId = "other" as Id<"branches">;
    void checker.start();
    await settle();
    expect(state().status).toBe("waiting");
    session.branchId = null;
    await settle(200);
    expect(state().status).toBe("done");
  });

  it("waits for package types that are on their way, but not forever", async () => {
    const { checker, asked, setTypes, state } = setup(many(2));
    setTypes({ loaded: false, coming: true });
    void checker.start();
    await settle(10_000);
    expect(asked).toEqual([]);
    await settle(30_000);
    expect(state()).toMatchObject({ status: "done", typed: false });
  });

  it("begins again when the types arrive halfway", async () => {
    const { checker, asked, onAsk, setTypes, state } = setup(many(3));
    setTypes({ loaded: false });
    onAsk((path) => {
      if (path === "f001.ts" && asked.length === 2) setTypes({ loaded: true });
    });
    void checker.start();
    await settle(1_000);
    expect(asked).toHaveLength(5);
    expect(state()).toMatchObject({ status: "done", typed: true, checked: 3 });
  });

  it("stops, and keeps what it found", async () => {
    const files = { ...many(5), "f000.ts": "bad" };
    const { checker, asked, onAsk, state, withProblems } = setup(files);
    onAsk((path) => path === "f002.ts" && checker.stop());
    void checker.start();
    await settle();
    expect(asked).toHaveLength(3);
    expect(state()).toMatchObject({ status: "stopped", checked: 2, total: 5 });
    expect(withProblems()).toEqual(["f000.ts"]);
  });

  it("keeps a small project up to date after an edit", async () => {
    const { checker, edit, state, withProblems } = setup({
      "a.ts": "",
      "gone.ts": "bad",
    });
    void checker.start();
    await settle();
    edit("a.ts", "bad");
    edit("gone.ts", null);
    expect(state().outdated).toBe(true);
    await settle();
    expect(state()).toMatchObject({ outdated: false, total: 1 });
    expect(withProblems()).toEqual(["a.ts"]);
  });

  it("only checks what matters again in a large project", async () => {
    const files = { ...many(60), "f050.ts": "bad" };
    const { checker, asked, edit, state, withProblems } = setup(files);
    void checker.start();
    await settle();
    asked.length = 0;
    edit("f010.ts", "bad");
    await settle();
    expect(asked).toEqual(["f010.ts", "f050.ts"]);
    expect(withProblems()).toEqual(["f010.ts", "f050.ts"]);
    expect(state()).toMatchObject({ status: "done", outdated: true });
  });

  it("says so when the service gives no answers", async () => {
    const { checker, breakDown, state } = setup(many(2));
    breakDown();
    void checker.start();
    await settle();
    expect(state().status).toBe("failed");
    expect(checker.hasFailed).toBe(true);
  });

  it("is silent once it is closed", async () => {
    const { checker, listeners, onAsk, seen } = setup(many(3));
    onAsk(() => checker.dispose());
    void checker.start();
    await settle(0);
    const { length } = seen;
    await settle();
    expect(seen).toHaveLength(length);
    expect(listeners.size).toBe(0);
  });
});

it("lists problems, not code to fade", () => {
  expect(
    toProblems("a.ts", [
      diagnostic("First line\nmore"),
      { ...diagnostic("unused"), severity: "unused" },
    ]),
  ).toEqual([
    {
      path: "a.ts",
      line: 3,
      column: 7,
      severity: "error",
      message: "First line (TS2322)",
      source: "ts",
    },
  ]);
});

describe("describeProjectCheck", () => {
  const done: ProjectCheck = {
    ...NO_CHECK,
    status: "done",
    checked: 12,
    total: 12,
    typed: true,
  };

  it("says what was checked and what wasn't", () => {
    expect(describeProjectCheck(NO_CHECK, true)).toMatch(/^Only the open/);
    expect(describeProjectCheck(done, true)).toBe(
      "Checked 12 TypeScript and JavaScript files.",
    );
    expect(
      describeProjectCheck({ ...done, status: "stopped", checked: 4 }, true),
    ).toBe("Stopped after 4 of 12 files.");
    expect(describeProjectCheck({ ...done, unanswered: 1 }, true)).toContain(
      "1 file couldn't be checked.",
    );
    const large = { ...done, total: 60, outdated: true };
    expect(describeProjectCheck(large, true)).toContain("out of date");
    // A small one is checked again by itself, moments later.
    expect(describeProjectCheck({ ...large, total: 3 }, true)).not.toContain(
      "out of date",
    );
    expect(describeProjectCheck({ ...done, total: 0 }, true)).toMatch(
      /^There are no/,
    );
  });

  it("is honest about missing package types", () => {
    const untyped = { ...done, typed: false, outdated: true };
    expect(describeProjectCheck(untyped, false)).toContain(
      "Without package types",
    );
    expect(describeProjectCheck(untyped, true)).toContain("have loaded since");
  });
});
