import { create } from "zustand";

import type {
  PageIssue,
  PageMetrics,
  PreviewMessage,
} from "../lib/preview-messages";

type Checked = Extract<PreviewMessage, { type: "checked" }>;
type ToPage =
  | { type: "check"; id: number; axe: string }
  | { type: "highlight"; selector: string };

/** The page settles first (up to 8 s), then the rules run. */
const TIMEOUT_MS = 40_000;

interface PageCheckStore {
  /** `failed`: the page never answered, or it left while being checked. */
  status: "idle" | "checking" | "done" | "failed";
  /** The page the results are of, e.g. "/about". */
  path: string | null;
  issues: PageIssue[];
  metrics: PageMetrics | null;
  /** Parts that couldn't run on that page. */
  skipped: Checked["failed"];
  /** Reaches the page on show; null while no app runs. */
  send: ((message: ToPage) => void) | null;
  /** Called by the preview's frame; returns how to disconnect. */
  connect: (send: (message: ToPage) => void) => () => void;
  /** The app went to another page or reloaded: the one being checked is gone. */
  pageLoaded: () => void;
  check: () => Promise<void>;
  finish: (message: Checked) => void;
  highlight: (selector: string) => void;
}

let current = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const SEVERITY_ORDER = { error: 0, warning: 1 };

/** The last check of the previewed page. One preview runs per page. */
export const usePageCheckStore = create<PageCheckStore>((set, get) => ({
  status: "idle",
  path: null,
  issues: [],
  metrics: null,
  skipped: [],
  send: null,
  connect: (send) => {
    set({ send });
    return () => {
      if (get().send !== send) return;
      get().pageLoaded();
      set({ send: null });
    };
  },
  pageLoaded: () => {
    // A page that left mid-check never answers.
    if (get().status !== "checking") return;
    clearTimeout(timer);
    current++;
    set({ status: "failed" });
  },
  check: async () => {
    if (!get().send || get().status === "checking") return;
    const id = ++current;
    set({ status: "checking" });
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (id === current) {
        current++;
        set({ status: "failed" });
      }
    }, TIMEOUT_MS);
    try {
      const { default: axe } = await import("../lib/axe-source");
      if (id === current) get().send?.({ type: "check", id, axe });
    } catch {
      if (id === current) set({ status: "failed" });
    }
  },
  finish: ({ id, path, issues, metrics, failed }) => {
    if (id !== current || get().status !== "checking") return;
    clearTimeout(timer);
    set({
      status: "done",
      path,
      metrics,
      skipped: failed,
      issues: [...issues].sort(
        (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
      ),
    });
  },
  highlight: (selector) => get().send?.({ type: "highlight", selector }),
}));
