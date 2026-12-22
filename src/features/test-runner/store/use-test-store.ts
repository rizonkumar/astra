import { create } from "zustand";

import type { TestFile } from "../lib/report";
import { countTests } from "../lib/report";
import type { TestTarget } from "../lib/runners";

export interface TestRunState {
  /** Results known so far, by path order. */
  files: TestFile[];
  /** What runs now; null while idle. */
  running: TestTarget | null;
  /** The container still boots or installs before the run can start. */
  waiting: boolean;
  /** Why the last run gave no results, with what it printed. */
  problem: { title: string; output: string } | null;
}

export const IDLE_TESTS: TestRunState = {
  files: [],
  running: null,
  waiting: false,
  problem: null,
};

interface TestStore {
  byProject: Record<string, TestRunState>;
  /** A run asked for from outside the panel, e.g. the command palette. */
  request: { nonce: number; projectId: string; target: TestTarget } | null;
  update: (projectId: string, patch: Partial<TestRunState>) => void;
  requestRun: (projectId: string, target: TestTarget) => void;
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
  requestRun: (projectId, target) =>
    set({ request: { nonce: ++nonce, projectId, target } }),
  clearRequest: () => set({ request: null }),
}));

/** Failing tests, for the activity bar's badge. */
export const useFailedTestCount = (projectId: string) =>
  useTestStore((store) => {
    const state = store.byProject[projectId];
    return state ? countTests(state.files).failed : 0;
  });
