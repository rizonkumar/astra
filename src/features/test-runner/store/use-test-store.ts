import { create } from "zustand";

import type { CoverageReport } from "../lib/coverage";
import type { CoverageSetup } from "../lib/coverage-setup";
import { countTests } from "../lib/counts";
import type { TestFile } from "../lib/report";
import type { TestTarget } from "../lib/runners";

export interface RunProblem {
  title: string;
  output: string;
}

export interface TestRunState {
  /** Which half of the panel shows. */
  view: "tests" | "coverage";
  /** Results known so far, by path order. */
  files: TestFile[];
  /** What runs now; null while idle. */
  running: TestTarget | null;
  /** The container still boots or installs before the run can start. */
  waiting: boolean;
  /** Why the last run gave no results, with what it printed. */
  problem: RunProblem | null;
  /** What the run does besides running tests. */
  activity: "tests" | "coverage" | "install";
  coverage: CoverageReport | null;
  /** Why the last coverage run measured nothing. */
  coverageProblem: (RunProblem & { fixable: boolean }) | null;
  /** The package to add before coverage can run. */
  setup: CoverageSetup | null;
}

export const IDLE_TESTS: TestRunState = {
  view: "tests",
  files: [],
  running: null,
  waiting: false,
  problem: null,
  activity: "tests",
  coverage: null,
  coverageProblem: null,
  setup: null,
};

interface TestStore {
  byProject: Record<string, TestRunState>;
  /** A run asked for from outside the panel, e.g. the command palette. */
  request: {
    nonce: number;
    projectId: string;
    target: TestTarget;
    coverage: boolean;
  } | null;
  update: (projectId: string, patch: Partial<TestRunState>) => void;
  requestRun: (
    projectId: string,
    target: TestTarget,
    options?: { coverage?: boolean },
  ) => void;
  clearRequest: () => void;
}

let nonce = 0;

/** Test results per project. They live as long as the page does. */
export const useTestStore = create<TestStore>((set) => ({
  byProject: {},
  request: null,
  update: (projectId, patch) =>
    set(({ byProject }) => ({
      byProject: {
        ...byProject,
        [projectId]: { ...(byProject[projectId] ?? IDLE_TESTS), ...patch },
      },
    })),
  requestRun: (projectId, target, { coverage = false } = {}) =>
    set({ request: { nonce: ++nonce, projectId, target, coverage } }),
  clearRequest: () => set({ request: null }),
}));

/** Failing tests, for the activity bar's badge. */
export const useFailedTestCount = (projectId: string) =>
  useTestStore((store) => {
    const state = store.byProject[projectId];
    return state ? countTests(state.files).failed : 0;
  });
