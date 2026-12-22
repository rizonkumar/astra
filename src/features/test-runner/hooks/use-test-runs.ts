import { useConvex } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useFileSaver } from "@/features/editor/hooks/use-file-saver";
import { useBackgroundRuntime } from "@/features/preview/hooks/use-background-runtime";
import { useFile } from "@/features/projects/hooks/use-files";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { mergeResults, parseReport } from "../lib/report";
import {
  buildCommand,
  detectRunner,
  isTestFile,
  NODE_REPORTER,
  NODE_REPORTER_PATH,
  REPORT_PATH,
  type TestTarget,
} from "../lib/runners";
import { IDLE_TESTS, useTestStore } from "../store/use-test-store";

const NOT_STARTED =
  "The project couldn't be set up in this tab. The Output panel shows why.";

const whenAborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });

/**
 * Finds the project's tests and runs them in this tab's container, against
 * main's saved files. One run at a time; results are kept per project.
 */
export const useTestRuns = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const { flushAll } = useFileSaver();
  const { files: paths, isLoading } = useProjectPaths(projectId);
  const packageId =
    paths.find((file) => file.path === "package.json")?.id ?? null;
  const packageFile = useFile(packageId);
  const runner = useMemo(
    () => detectRunner(packageFile?.content),
    [packageFile?.content],
  );

  const testFiles = useMemo(
    () => paths.filter((file) => isTestFile(file.path)),
    [paths],
  );

  const [wanted, setWanted] = useState(false);
  const { runtime, isolated } = useBackgroundRuntime(projectId, wanted);
  const state = useTestStore((store) => store.byProject[projectId]);
  const update = useTestStore((store) => store.update);
  const controller = useRef<AbortController | null>(null);

  // Leaving the project stops its run.
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
      if (useTestStore.getState().byProject[projectId]) {
        update(projectId, { running: null, waiting: false });
      }
    },
    [projectId, update],
  );

  const run = useCallback(
    async (target: TestTarget) => {
      if (!runner || controller.current) return;
      const mine = new AbortController();
      controller.current = mine;
      const { signal } = mine;
      const { command, label } = buildCommand(runner, target);
      const report = (output: string) =>
        update(projectId, { problem: { title: `$ ${label}`, output } });
      update(projectId, { running: target, waiting: true, problem: null });
      setWanted(true);
      try {
        const snapshot = runtime.getSnapshot();
        if (snapshot.status === "error" && !snapshot.canRunCommands) {
          runtime.reload();
        }
        // What is on screen is what gets tested.
        await flushAll().catch(() => undefined);
        await Promise.race([runtime.whenRunnable(), whenAborted(signal)]);
        if (signal.aborted) return;
        if (!runtime.getSnapshot().canRunCommands) return report(NOT_STARTED);
        runtime.sync(await convex.query(api.files.getFiles, { projectId }));
        // An old report must not pass for this run's.
        await runtime.writeToolFile(REPORT_PATH, "");
        if (runner.id === "node") {
          await runtime.writeToolFile(NODE_REPORTER_PATH, NODE_REPORTER);
        }
        if (signal.aborted) return;
        update(projectId, { waiting: false });
        const result = await runtime.runUserCommand(command, label, signal);
        if (signal.aborted) return;
        const text = await runtime
          .installedFiles()
          ?.readFile(REPORT_PATH)
          .catch(() => "");
        const results = parseReport(runtime.redact(text ?? ""));
        if (!results || (results.length === 0 && result.exitCode !== 0)) {
          return report(result.output.trim() || "The run printed nothing.");
        }
        const known =
          target.kind === "all"
            ? []
            : (useTestStore.getState().byProject[projectId]?.files ?? []);
        update(projectId, {
          files: mergeResults(
            known,
            results,
            target.kind === "test" && runner.id !== "node" ? target : undefined,
          ),
        });
      } catch (error) {
        console.error("[tests] the run failed", error);
        if (!signal.aborted) report(NOT_STARTED);
      } finally {
        if (controller.current === mine) {
          controller.current = null;
          update(projectId, { running: null, waiting: false });
        }
      }
    },
    [runner, runtime, projectId, convex, flushAll, update],
  );

  const stop = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    update(projectId, { running: null, waiting: false });
  }, [projectId, update]);

  // Asked for from the command palette or the editor.
  const request = useTestStore((store) => store.request);
  useEffect(() => {
    if (!request || request.projectId !== projectId || !runner || !isolated) {
      return;
    }
    useTestStore.getState().clearRequest();
    void run(request.target);
  }, [request, projectId, runner, isolated, run]);

  return {
    ...(state ?? IDLE_TESTS),
    /** False until the project's files and package.json are known. */
    loaded: !isLoading && (packageId === null || packageFile !== undefined),
    runner,
    testFiles,
    isolated,
    run: (target: TestTarget) => void run(target),
    stop,
  };
};
