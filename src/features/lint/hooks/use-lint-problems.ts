import { useEffect, useMemo, useRef } from "react";

import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { isCodeFile } from "@/features/intellisense/lib/code-files";
import type { IntelSession } from "@/features/intellisense/lib/session";
import {
  useProblemsStore,
  type Problem,
} from "@/features/projects/components/panel/problems";
import { useFiles } from "@/features/projects/hooks/use-files";
import { buildPaths } from "@/lib/file-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getLinter } from "../lib/project-linter";

const CONFIG_FILE = /^(?:eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.\w+)?)$/;
const PROBLEMS_DELAY_MS = 900;
/** Time for a changed configuration to reach the container. */
const CONFIG_DELAY_MS = 1_000;
const MAX_CHECKED_TABS = 30;

/** Where the configuration is, and a key that changes when it does. */
const useLintConfig = (projectId: Id<"projects">) => {
  const records = useFiles(projectId);
  return useMemo(() => {
    const configs = (records ?? []).filter(
      ({ name, type }) =>
        type === "file" &&
        (CONFIG_FILE.test(name) ||
          name === ".eslintignore" ||
          name === "package.json"),
    );
    const config = configs.find(({ name }) => CONFIG_FILE.test(name));
    return {
      path: config
        ? (buildPaths(records ?? []).get(config._id) ?? config.name)
        : "package.json",
      key: configs.map(({ _id, updatedAt }) => `${_id}:${updatedAt}`).join(),
    };
  }, [records]);
};

/** Keeps the Problems panel current with what ESLint says of every open file. */
export const useLintProblems = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  const openTabs = useEditorStore(
    (store) => getTabState(store.tabs, projectId).openTabs,
  );
  const config = useLintConfig(projectId);

  const lastKey = useRef("");
  useEffect(() => {
    const previous = lastKey.current;
    lastKey.current = config.key;
    // The first one is what the container starts with.
    if (!previous || previous === config.key) return;
    const timer = setTimeout(getLinter(projectId).restart, CONFIG_DELAY_MS);
    return () => clearTimeout(timer);
  }, [projectId, config.key]);

  useEffect(() => {
    if (!session) return;
    const linter = getLinter(projectId);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let round = 0;

    const check = async () => {
      const current = ++round;
      const next = new Map<string, Problem[]>();
      for (const fileId of openTabs.slice(0, MAX_CHECKED_TABS)) {
        const path = session.pathOf(fileId);
        const text = path && session.textOf(path);
        if (!path || text === null || !isCodeFile(path)) continue;
        const found = await linter.lint(path, text);
        if (current !== round) return;
        if (!found) continue;
        next.set(
          path,
          found.map(({ line, column, severity, message, rule }) => ({
            path,
            line,
            column,
            severity,
            message,
            source: `eslint ${rule}`.trim(),
          })),
        );
      }
      if (linter.failure) {
        next.set(config.path, [
          {
            path: config.path,
            line: 1,
            column: 1,
            severity: "error",
            message: `ESLint couldn't start: ${linter.failure.split("\n")[0]}`,
            source: "eslint",
          },
        ]);
      }
      useProblemsStore.getState().setLintProblems(next);
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void check(), PROBLEMS_DELAY_MS);
    };
    const stops = [session.subscribe(schedule), linter.subscribe(schedule)];
    schedule();
    return () => {
      round = -1;
      if (timer) clearTimeout(timer);
      stops.forEach((stop) => stop());
    };
  }, [session, projectId, openTabs, config.path]);

  useEffect(
    () => () => useProblemsStore.getState().setLintProblems(new Map()),
    [session],
  );
};
