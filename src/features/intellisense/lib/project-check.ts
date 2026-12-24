import type { Problem } from "@/features/projects/components/panel/problems";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isAssetImport } from "./code-checker";
import { isCodeFile } from "./code-files";
import type { TsDiagnostic } from "./protocol";
import type { IntelSession } from "./session";

export interface ProjectCheck {
  status: "idle" | "waiting" | "checking" | "done" | "stopped" | "failed";
  /** Files looked at so far, of `total`. */
  checked: number;
  total: number;
  /** Files the service gave no answer for. */
  unanswered: number;
  /** The packages' types were there, so every kind of error was looked for. */
  typed: boolean;
  /** Something changed since, which may have changed files not checked again. */
  outdated: boolean;
}

export const NO_CHECK: ProjectCheck = {
  status: "idle",
  checked: 0,
  total: 0,
  unanswered: 0,
  typed: false,
  outdated: false,
};

/** The problems among a file's diagnostics, as the Problems panel lists them. */
export const toProblems = (
  path: string,
  diagnostics: readonly TsDiagnostic[],
): Problem[] =>
  diagnostics.flatMap(({ severity, message, code, line, column }) =>
    severity === "unused"
      ? []
      : [
          {
            path,
            line,
            column,
            severity,
            message: `${message.split("\n")[0]} (TS${code})`,
            source: "ts",
          },
        ],
  );

export interface ProjectCheckHost {
  /** Whose files to check: a branch's, or main's when null. */
  branchId: Id<"branches"> | null;
  typesLoaded: () => boolean;
  /** Packages are installed, so their types will be there soon. */
  typesComing: () => boolean;
  publish: (
    check: ProjectCheck,
    problems: ReadonlyMap<string, Problem[]>,
  ) => void;
}

/** Up to this many files are checked again by themselves after an edit. */
const REFRESH_LIMIT = 25;

const TIMING = {
  /** How long to leave the worker alone after an edit. */
  quietMs: 500,
  refreshMs: 1_500,
  pollMs: 100,
  typesMs: 30_000,
  publishMs: 250,
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Result {
  /** The text that was checked, to notice when it has changed. */
  text: string;
  problems: Problem[];
}

/**
 * Asks the running language service for the errors of every code file, one
 * file per request, so what the editor asks for never waits for more than one.
 */
export class ProjectChecker {
  private state = NO_CHECK;
  private readonly results = new Map<string, Result>();
  /** Which run is current; an earlier one stops when it sees another. */
  private run = 0;
  private changes = 0;
  /** `changes` when the last check began. */
  private startedAt = 0;
  private lastChange = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly timing: typeof TIMING;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly session: Pick<
      IntelSession,
      "call" | "subscribe" | "allPaths" | "textOf" | "hasProject" | "branchId"
    >,
    private readonly host: ProjectCheckHost,
    timing: Partial<typeof TIMING> = {},
  ) {
    this.timing = { ...TIMING, ...timing };
    this.unsubscribe = session.subscribe(this.onChange);
  }

  /** The service behind it gave no answers; it needs a new one. */
  get hasFailed() {
    return this.state.status === "failed";
  }

  start = async () => {
    const run = ++this.run;
    const isOver = () => run !== this.run;
    this.cancelRefresh();
    this.results.clear();
    this.publish({ ...NO_CHECK, status: "waiting" });

    const { session, host, timing } = this;
    while (!session.hasProject || session.branchId !== host.branchId) {
      await pause(timing.pollMs);
      if (isOver()) return;
    }
    const giveUp = Date.now() + timing.typesMs;
    while (!host.typesLoaded() && host.typesComing() && Date.now() < giveUp) {
      await pause(timing.pollMs);
      if (isOver()) return;
    }

    // Types that arrive halfway would leave half of the files half checked.
    let typed: boolean;
    let unanswered: number;
    let total: number;
    do {
      typed = host.typesLoaded();
      unanswered = 0;
      this.results.clear();
      this.startedAt = this.changes;
      const paths = this.codePaths();
      total = paths.length;
      let checked = 0;
      let published = 0;
      this.publish({ ...NO_CHECK, status: "checking", total, typed });
      for (const path of paths) {
        while (Date.now() - this.lastChange < timing.quietMs) {
          await pause(timing.pollMs);
          if (isOver()) return;
        }
        if (host.typesLoaded() !== typed) break;
        const result = await this.check(path);
        if (isOver()) return;
        if (result) this.results.set(path, result);
        else if (session.textOf(path) !== null) unanswered++;
        checked++;
        this.state = { ...this.state, checked, unanswered };
        if (Date.now() - published >= timing.publishMs) {
          published = Date.now();
          this.publish(this.state);
        }
      }
    } while (host.typesLoaded() !== typed);

    if (total > 0 && unanswered === total) {
      this.publish({ ...this.state, status: "failed" });
      return;
    }
    const outdated = this.changes !== this.startedAt;
    this.publish({ ...this.state, status: "done", outdated });
    if (outdated) this.scheduleRefresh();
  };

  stop = () => {
    const { status, checked } = this.state;
    if (status !== "waiting" && status !== "checking") return;
    this.run++;
    if (checked === 0) {
      this.publish(NO_CHECK);
      return;
    }
    const outdated = this.changes !== this.startedAt;
    this.publish({ ...this.state, status: "stopped", outdated });
    if (outdated) this.scheduleRefresh();
  };

  dispose = () => {
    this.run++;
    this.cancelRefresh();
    this.unsubscribe();
  };

  private codePaths() {
    return this.session.allPaths().filter(isCodeFile).sort();
  }

  private async check(path: string): Promise<Result | null> {
    const text = this.session.textOf(path);
    if (text === null) return null;
    const found = await this.session.call("errors", path).catch(() => null);
    return (
      found && {
        text,
        problems: toProblems(
          path,
          found.filter((item) => !isAssetImport(item)),
        ),
      }
    );
  }

  private publish(state: ProjectCheck) {
    this.state = state;
    const paths = [...this.results.keys()].sort();
    this.host.publish(
      state,
      new Map(paths.map((path) => [path, this.results.get(path)!.problems])),
    );
  }

  private onChange = () => {
    this.changes++;
    this.lastChange = Date.now();
    const { status, outdated } = this.state;
    if (status !== "done" && status !== "stopped") return;
    if (!outdated) this.publish({ ...this.state, outdated: true });
    this.scheduleRefresh();
  };

  private cancelRefresh() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private scheduleRefresh() {
    this.cancelRefresh();
    this.timer = setTimeout(() => void this.refresh(), this.timing.refreshMs);
  }

  /**
   * Checks the files that changed and those with problems again. In a small
   * project that is every file, so its list stays up to date.
   */
  private async refresh() {
    const run = ++this.run;
    const { changes, session, results } = this;
    const isOver = () => run !== this.run || changes !== this.changes;
    const isDone = this.state.status === "done";
    const typed = this.host.typesLoaded();
    const paths = this.codePaths();
    const existing = new Set(paths);
    for (const path of results.keys()) {
      if (!existing.has(path)) results.delete(path);
    }

    const isAll = isDone && paths.length <= REFRESH_LIMIT;
    const hasChanged = (path: string) => {
      const result = results.get(path);
      // One a stopped check never reached isn't a change.
      return result ? result.text !== session.textOf(path) : isDone;
    };
    const targets = isAll
      ? paths
      : [
          ...paths.filter(hasChanged),
          ...paths.filter(
            (path) => !hasChanged(path) && results.get(path)?.problems.length,
          ),
        ].slice(0, REFRESH_LIMIT);

    let unanswered = 0;
    for (const path of targets) {
      const result = await this.check(path);
      if (isOver()) return;
      if (result) results.set(path, result);
      else unanswered++;
    }
    this.publish(
      isAll
        ? {
            status: "done",
            checked: paths.length,
            total: paths.length,
            unanswered,
            typed,
            outdated: false,
          }
        : this.state,
    );
  }
}

const files = (count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? "file" : "files"}`;

/** It checks every file again by itself, so a change isn't worth a word. */
export const isKeptUpToDate = ({ status, total }: ProjectCheck) =>
  status === "done" && total <= REFRESH_LIMIT;

/** What was checked, in plain words; `typesLoaded` is how it is now. */
export const describeProjectCheck = (
  check: ProjectCheck,
  typesLoaded: boolean,
) => {
  const { status, checked, total, unanswered, typed } = check;
  const outdated = check.outdated && !isKeptUpToDate(check);
  switch (status) {
    case "idle":
      return "Only the open files and the dev server's output are checked.";
    case "waiting":
      return "Getting the project ready to check…";
    case "checking":
      return "Checking all files…";
    case "failed":
      return "The files couldn't be checked. Check your connection and try again.";
  }
  if (total === 0) {
    return check.outdated
      ? "Files changed since the check, so it may be out of date."
      : "There are no TypeScript or JavaScript files to check.";
  }
  const typesNote = typesLoaded
    ? "Package types have loaded since, so check again to see every error."
    : "Without package types only some errors can be found. Start the preview or a terminal to load them, then check again.";
  return [
    status === "stopped"
      ? `Stopped after ${checked.toLocaleString("en")} of ${files(total)}.`
      : `Checked ${total.toLocaleString("en")} TypeScript and JavaScript ${total === 1 ? "file" : "files"}.`,
    unanswered > 0 && `${files(unanswered)} couldn't be checked.`,
    !typed && typesNote,
    // Not said twice: loading the types is a change too.
    outdated &&
      (typed || !typesLoaded) &&
      "Something changed since, so this may be out of date.",
  ]
    .filter(Boolean)
    .join(" ");
};
