import { useMemo } from "react";
import { create } from "zustand";

import { toProjectPath } from "@/features/preview/lib/terminal-links";

export type ProblemSeverity = "error" | "warning";

export interface Problem {
  /** Project-relative path, e.g. "src/App.tsx". */
  path: string;
  line: number;
  column: number;
  severity: ProblemSeverity;
  message: string;
  /** Who reported it, e.g. "ts", "vite", "eslint". */
  source?: string;
}

/**
 * Output after the last of these lines is current: an HMR update, a rebuild
 * or a clean compile means earlier errors were (probably) fixed.
 */
const RESET_LINE =
  /hmr update|page reload|compiled successfully|built in \d|found 0 errors|no errors/i;

/** With the brackets and signs of route files: `app/[id]/(shop)/$slug.tsx`. */
const PATH = String.raw`[\w@./~$+()[\]-]+\.[a-zA-Z]{1,5}`;
/** tsc: `src/App.tsx(12,5): error TS2322: …` */
const TSC = new RegExp(
  String.raw`^\s*(${PATH})\((\d+),(\d+)\): (error|warning) (TS\d+): (.+)$`,
);
/** tsc --pretty / generic: `src/App.tsx:12:5 - error TS2322: …` or `…:12:5: error: …` */
const COLON = new RegExp(
  String.raw`^\s*(${PATH}):(\d+):(\d+)(?::| -)\s*(error|warning)(?: (TS\d+))?:?\s*(.+)$`,
  "i",
);
/** Vite plugin errors: `[plugin:vite:react-babel] /home/project/src/App.tsx: Unexpected token (12:5)` */
const VITE = new RegExp(
  String.raw`\[plugin:([^\]]+)\]\s+(${PATH}):\s*(.+?)\s*\((\d+):(\d+)\)`,
);
/** How many lines after an esbuild header its `file:line:col:` may appear. */
const ESBUILD_LOCATION_WINDOW = 8;
/** esbuild: `✘ [ERROR] message` followed (a few lines later) by `src/App.tsx:12:5:` */
const ESBUILD_HEAD = /^\s*[✘▲]\s*\[(ERROR|WARNING)\]\s*(.+)$/;
const ESBUILD_LOCATION = new RegExp(String.raw`^\s*(${PATH}):(\d+):(\d+):\s*$`);
/** ESLint stylish: a path line, then `  12:5  error  message  rule-name` rows. */
const ESLINT_FILE = new RegExp(String.raw`^(/?${PATH})$`);
const ESLINT_ROW = /^\s+(\d+):(\d+)\s+(error|warning)\s+(.+?)(?:\s{2,}(\S+))?$/;

/** Makes a container path project-relative: `/home/project/src/a.ts` → `src/a.ts`. */
export const normalizeProblemPath = (path: string) =>
  toProjectPath(path)?.path ?? path.replace(/^\//, "");

/** Parses build/dev-server output (plain text) into problems, newest output only. */
export const parseProblems = (output: string): Problem[] => {
  const lines = output.split("\n");
  let start = 0;
  lines.forEach((line, index) => {
    if (RESET_LINE.test(line)) start = index + 1;
  });

  const problems = new Map<string, Problem>();
  const add = (problem: Problem) => {
    const path = normalizeProblemPath(problem.path);
    if (!path || path.includes("node_modules")) return;
    const entry = { ...problem, path, message: problem.message.trim() };
    problems.set(
      `${entry.path}:${entry.line}:${entry.column}:${entry.message}`,
      entry,
    );
  };

  let esbuild: { severity: ProblemSeverity; message: string } | null = null;
  let esbuildAge = 0;
  let eslintFile: string | null = null;

  for (const line of lines.slice(start)) {
    // A location belongs to the header just above it, not one from long ago.
    if (esbuild && ++esbuildAge > ESBUILD_LOCATION_WINDOW) esbuild = null;
    let match = TSC.exec(line);
    if (match) {
      add({
        path: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        severity: match[4] as ProblemSeverity,
        message: `${match[6]} (${match[5]})`,
        source: "ts",
      });
      continue;
    }
    match = COLON.exec(line);
    if (match) {
      add({
        path: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        severity: match[4].toLowerCase() as ProblemSeverity,
        message: match[5] ? `${match[6]} (${match[5]})` : match[6],
        source: match[5] ? "ts" : undefined,
      });
      continue;
    }
    match = VITE.exec(line);
    if (match) {
      add({
        path: match[2],
        line: Number(match[4]),
        column: Number(match[5]),
        severity: "error",
        message: match[3],
        source: match[1],
      });
      continue;
    }
    match = ESBUILD_HEAD.exec(line);
    if (match) {
      esbuild = {
        severity: match[1] === "ERROR" ? "error" : "warning",
        message: match[2],
      };
      esbuildAge = 0;
      continue;
    }
    match = ESBUILD_LOCATION.exec(line);
    if (match && esbuild) {
      add({
        path: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        severity: esbuild.severity,
        message: esbuild.message,
        source: "esbuild",
      });
      esbuild = null;
      continue;
    }
    match = ESLINT_FILE.exec(line.trim());
    if (match && line === line.trimStart()) {
      eslintFile = match[1];
      continue;
    }
    match = ESLINT_ROW.exec(line);
    if (match && eslintFile) {
      add({
        path: eslintFile,
        line: Number(match[1]),
        column: Number(match[2]),
        severity: match[3] as ProblemSeverity,
        message: match[4],
        source: match[5] ? `eslint ${match[5]}` : "eslint",
      });
      continue;
    }
    if (!line.trim()) eslintFile = null;
  }

  return [...problems.values()];
};

/** What a check of every file found, by path; clean files are there too. */
interface ProjectProblems {
  files: ReadonlyMap<string, Problem[]>;
  /** Nothing changed since and package types were there. */
  isCurrent: boolean;
}

export const NO_PROJECT_PROBLEMS: ProjectProblems = {
  files: new Map(),
  isCurrent: false,
};

interface ProblemsStore {
  /** From the dev server's and commands' output. */
  problems: Problem[];
  /** Live from the editor's language service, for each open file. */
  editorProblems: ReadonlyMap<string, Problem[]>;
  /** From the project's ESLint, for each open file it could check. */
  lintProblems: ReadonlyMap<string, Problem[]>;
  /** CSS mistakes and clashing Tailwind classes, for each open file. */
  styleProblems: ReadonlyMap<string, Problem[]>;
  /** From "Check all files", also for files nobody opened. */
  projectProblems: ProjectProblems;
  setProblems: (problems: Problem[]) => void;
  setLintProblems: (problems: ReadonlyMap<string, Problem[]>) => void;
  setEditorProblems: (problems: ReadonlyMap<string, Problem[]>) => void;
  setStyleProblems: (problems: ReadonlyMap<string, Problem[]>) => void;
  setProjectProblems: (problems: ProjectProblems) => void;
}

const problemKey = ({ path, line, message }: Problem) =>
  `${path}:${line}:${message}`;

/**
 * One list from all sources. The editor knows the current text, so for a
 * file it checks, older errors of the same tool in the output and those of a
 * check of the whole project are left out.
 */
export const mergeProblems = (
  output: Problem[],
  editor: ReadonlyMap<string, Problem[]>,
  lint: ReadonlyMap<string, Problem[]> = new Map(),
  styles: ReadonlyMap<string, Problem[]> = new Map(),
  project: ProjectProblems = NO_PROJECT_PROBLEMS,
): Problem[] => {
  const sources = [editor, lint, styles, project.files];
  if (sources.every(({ size }) => size === 0)) return output;
  const live = [
    ...editor.values(),
    ...lint.values(),
    ...styles.values(),
    ...[...project.files]
      .filter(([path]) => !editor.has(path))
      .map(([, problems]) => problems),
  ].flat();
  const known = new Set(live.map(problemKey));
  return [
    ...live,
    ...output.filter(
      (problem) =>
        !(
          problem.source === "ts" &&
          (editor.has(problem.path) ||
            (project.isCurrent && project.files.has(problem.path)))
        ) &&
        !(problem.source?.startsWith("eslint") && lint.has(problem.path)) &&
        !known.has(problemKey(problem)),
    ),
  ];
};

/** The open project's problems, from its output and from the editor. */
export const useProblemsStore = create<ProblemsStore>((set) => ({
  problems: [],
  editorProblems: new Map(),
  lintProblems: new Map(),
  styleProblems: new Map(),
  projectProblems: NO_PROJECT_PROBLEMS,
  setProblems: (problems) => set({ problems }),
  setLintProblems: (lintProblems) => set({ lintProblems }),
  setEditorProblems: (editorProblems) => set({ editorProblems }),
  setStyleProblems: (styleProblems) => set({ styleProblems }),
  setProjectProblems: (projectProblems) => set({ projectProblems }),
}));

const useMergedProblems = (project: ProjectProblems) => {
  const output = useProblemsStore((store) => store.problems);
  const editor = useProblemsStore((store) => store.editorProblems);
  const lint = useProblemsStore((store) => store.lintProblems);
  const styles = useProblemsStore((store) => store.styleProblems);
  return useMemo(
    () => mergeProblems(output, editor, lint, styles, project),
    [output, editor, lint, styles, project],
  );
};

/** Everything the Problems panel lists, with what a check of all files found. */
export const useListedProblems = () =>
  useMergedProblems(useProblemsStore((store) => store.projectProblems));

export interface ProblemFilter {
  text: string;
  errorsOnly: boolean;
  /** Only this file's; null for every file. */
  path: string | null;
}

/** The problems with every word of the text in their message, file or source. */
export const filterProblems = (
  problems: Problem[],
  { text, errorsOnly, path }: ProblemFilter,
) => {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 && !errorsOnly && path === null) return problems;
  return problems.filter((problem) => {
    if (errorsOnly && problem.severity !== "error") return false;
    if (path !== null && problem.path !== path) return false;
    const searched =
      `${problem.path} ${problem.message} ${problem.source ?? ""}`.toLowerCase();
    return words.every((word) => searched.includes(word));
  });
};

const count = (problems: Problem[], severity: ProblemSeverity) =>
  problems.filter((problem) => problem.severity === severity).length;

const countsOf = (problems: Problem[]) => ({
  errors: count(problems, "error"),
  warnings: count(problems, "warning"),
});

/**
 * Error and warning counts, for the status bar and the panel tab. Only of the
 * open files and the output, which are live: a check of all files can find
 * hundreds that were there before, and the panel counts those itself.
 */
export const useProblemCounts = () =>
  countsOf(useMergedProblems(NO_PROJECT_PROBLEMS));

export const useListedProblemCounts = () => countsOf(useListedProblems());

/** Problems sent to the agent at once; the first ones often cause the rest. */
const MAX_FIXED = 60;

/** One file's problems, as "Fix with agent" hands them over. */
export const fixRequest = (
  path: string,
  problems: Problem[],
  onBranch: boolean,
) => {
  const lines = problems
    .slice(0, MAX_FIXED)
    .map(
      ({ line, column, severity, message, source }) =>
        `${path}:${line}:${column} ${severity}: ${message}${source ? ` [${source}]` : ""}`,
    );
  const left = problems.length - lines.length;
  if (left > 0) lines.push(`… and ${left} more in this file`);
  const what = problems.length === 1 ? "this problem" : "these problems";
  return {
    title: `Problems in ${path.split("/").pop()}`,
    output: lines.join("\n"),
    request: `Fix ${what} in ${path}${onBranch ? ", as it is on the branch open in the editor" : ""}. Find the cause, which may be in another file, and change the code without hiding the errors.`,
  };
};
