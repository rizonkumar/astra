import { useConvex } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useFileSaver } from "@/features/editor/hooks/use-file-saver";
import { useBackgroundRuntime } from "@/features/preview/hooks/use-background-runtime";
import { snapshotFiles } from "@/features/preview/lib/file-tree";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useFile } from "@/features/projects/hooks/use-files";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { withPlainBreaks } from "../lib/coverage";
import { parseCoverage } from "../lib/parse-coverage";
import { COVERAGE_SCRIPT } from "../lib/coverage-script";
import {
  addPackageCommand,
  editBetween,
  findMissingSetup,
  LOCKFILES,
  packageManagerOf,
  type CoverageSetup,
} from "../lib/coverage-setup";
import { mergeResults, parseReport } from "../lib/report";
import {
  buildCommand,
  COVERAGE_DIR,
  COVERAGE_PATH,
  COVERAGE_SCRIPT_PATH,
  COVERED_TESTS_PATH,
  detectRunner,
  isTestFile,
  NODE_REPORTER,
  NODE_REPORTER_PATH,
  REPORT_PATH,
  type TestTarget,
} from "../lib/runners";
import {
  IDLE_TESTS,
  useTestStore,
  type TestRunState,
} from "../store/use-test-store";

const NOT_STARTED =
  "The project couldn't be set up in this tab. The Output panel shows why.";

const NO_NODE_COVERAGE =
  "Node measured nothing: its own coverage doesn't work in the browser. Coverage works here with Vitest and Jest.";
const NO_COVERAGE =
  "The tests ran, but the runner measured none of the project's files. Check the coverage settings in its config, and that the tests import your code.";

const COVERAGE_FILES = [
  COVERAGE_DIR,
  COVERAGE_PATH,
  COVERED_TESTS_PATH,
  COVERAGE_SCRIPT_PATH,
];

/** Coverage reports are big and list the project's files: none stay behind. */
const removeCoverageFiles = (runtime: PreviewRuntime) =>
  Promise.all(COVERAGE_FILES.map((path) => runtime.removeToolFile(path)));

/** Boils the runner's reports down in the container, where size is no matter. */
const summarise = async (runtime: PreviewRuntime, signal: AbortSignal) => {
  await runtime.writeToolFile(COVERAGE_SCRIPT_PATH, COVERAGE_SCRIPT);
  const process = await runtime.startTool(COVERAGE_SCRIPT_PATH);
  const stop = () => process.kill();
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  // Nothing reads what it prints, and an unread pipe can hold it up.
  void process.output.pipeTo(new WritableStream()).catch(() => undefined);
  await process.exit.finally(() => signal.removeEventListener("abort", stop));
};

const readTool = async (runtime: PreviewRuntime, path: string) =>
  (await runtime
    .installedFiles()
    ?.readFile(path)
    .catch(() => "")) ?? "";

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

  /**
   * One job at a time: takes the turn, readies the container with the files
   * on screen, and lets go of the turn when `work` is done or stopped.
   */
  const start = useCallback(
    async (
      begin: Partial<TestRunState>,
      onProblem: (output: string) => void,
      work: (
        signal: AbortSignal,
        files: ReturnType<typeof snapshotFiles>,
      ) => Promise<void>,
    ) => {
      if (controller.current) return;
      const mine = new AbortController();
      controller.current = mine;
      const { signal } = mine;
      update(projectId, { running: { kind: "all" }, waiting: true, ...begin });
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
        if (!runtime.getSnapshot().canRunCommands) {
          return onProblem(NOT_STARTED);
        }
        const files = await convex.query(api.files.getFiles, { projectId });
        runtime.sync(files);
        await work(signal, snapshotFiles(files));
      } catch (error) {
        console.error("[tests] the run failed", error);
        if (!signal.aborted) onProblem(NOT_STARTED);
      } finally {
        if (controller.current === mine) {
          controller.current = null;
          update(projectId, { running: null, waiting: false });
        }
      }
    },
    [runtime, projectId, convex, flushAll, update],
  );

  const run = useCallback(
    async (
      target: TestTarget,
      { coverage = false }: { coverage?: boolean } = {},
    ) => {
      if (!runner) return;
      const { command, label } = buildCommand(runner, target, { coverage });
      const title = `$ ${label}`;
      const report = (output: string) =>
        update(projectId, {
          problem: { title, output },
          ...(coverage && {
            coverageProblem: { title, output, fixable: true },
          }),
        });

      const work: Parameters<typeof start>[2] = async (signal, before) => {
        const installed = runtime.installedFiles();
        if (coverage && installed) {
          const setup = await findMissingSetup(runner.id, installed.readFile);
          if (signal.aborted) return;
          if (setup) return update(projectId, { setup });
        }
        // An old report must not pass for this run's.
        await Promise.all([
          runtime.writeToolFile(REPORT_PATH, ""),
          removeCoverageFiles(runtime),
        ]);
        if (runner.id === "node") {
          await runtime.writeToolFile(NODE_REPORTER_PATH, NODE_REPORTER);
        }
        if (signal.aborted) return;
        update(projectId, { waiting: false });
        try {
          const result = await runtime.runUserCommand(command, label, signal);
          if (signal.aborted) return;
          const small = coverage && runner.id !== "node";
          if (small) await summarise(runtime, signal);
          if (signal.aborted) return;
          // The runner's own report has the coverage in it: too big to read.
          const text = await readTool(
            runtime,
            small ? COVERED_TESTS_PATH : REPORT_PATH,
          );
          const results = parseReport(runtime.redact(text));
          if (signal.aborted) return;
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
              target.kind === "test" && runner.id !== "node"
                ? target
                : undefined,
            ),
          });
          if (!coverage) return;

          const [measured, after] = await Promise.all([
            readTool(runtime, COVERAGE_PATH),
            convex.query(api.files.getFiles, { projectId }),
          ]);
          if (signal.aborted) return;
          const covered = parseCoverage(measured, before, snapshotFiles(after));
          if (covered?.length) {
            update(projectId, {
              coverage: { files: covered, measuredAt: Date.now() },
            });
            return;
          }
          const why = runner.id === "node" ? NO_NODE_COVERAGE : NO_COVERAGE;
          update(projectId, {
            coverageProblem: {
              title,
              // No change to the project gives the container a V8 to ask.
              fixable: runner.id !== "node",
              output: [why, result.output.trim()].filter(Boolean).join("\n\n"),
            },
          });
        } finally {
          await removeCoverageFiles(runtime).catch(() => undefined);
        }
      };

      await start(
        {
          running: target,
          activity: coverage ? "coverage" : "tests",
          problem: null,
          view: coverage ? "coverage" : "tests",
          ...(coverage && { coverageProblem: null, setup: null }),
        },
        report,
        work,
      );
    },
    [runner, runtime, projectId, convex, update, start],
  );

  /**
   * Adds the package coverage needs, as `npm install --save-dev` would, and
   * saves what that changed in package.json and the lockfile to the project.
   * Only ever called from a click. Runs the tests with coverage after.
   */
  const addSetup = useCallback(
    async (setup: CoverageSetup) => {
      let added = false;
      const fail = (output: string) =>
        update(projectId, {
          coverageProblem: {
            title: `Adding ${setup.name}`,
            output,
            fixable: true,
          },
        });
      await start(
        { activity: "install", coverageProblem: null },
        fail,
        async (signal, before) => {
          const project = await convex.query(api.projects.getById, {
            id: projectId,
          });
          const manager = packageManagerOf(project?.settings?.installCommand);
          const changed = [...before].flatMap(([id, { path, content }]) =>
            content !== undefined &&
            (path === "package.json" || path === LOCKFILES[manager])
              ? [{ id, path, text: withPlainBreaks(content) }]
              : [],
          );
          const manifest = changed.find(({ path }) => path === "package.json");
          if (!manifest || signal.aborted) return;
          const command = addPackageCommand(manager, setup, manifest.text);
          update(projectId, { waiting: false });
          const result = await runtime.runUserCommand(command, command, signal);
          if (signal.aborted) return;
          if (result.exitCode !== 0) {
            return fail(result.output.trim() || "The install printed nothing.");
          }
          const installed = runtime.installedFiles();
          if (!installed) return fail(NOT_STARTED);
          const files = await Promise.all(
            changed.map(async ({ id, path, text }) => ({
              id,
              length: text.length,
              edits: editBetween(
                text,
                withPlainBreaks(await installed.readFile(path)),
              ),
            })),
          );
          if (signal.aborted) return;
          try {
            await convex.mutation(api.files.applyEdits, { projectId, files });
          } catch (error) {
            console.error("[tests] couldn't save package.json", error);
            return fail(
              getMutationErrorMessage(
                error,
                "The package was installed, but package.json couldn't be saved. Try again.",
              ),
            );
          }
          added = true;
        },
      );
      if (added) await run({ kind: "all" }, { coverage: true });
    },
    [start, run, runtime, projectId, convex, update],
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
    void run(request.target, { coverage: request.coverage });
  }, [request, projectId, runner, isolated, run]);

  return {
    ...(state ?? IDLE_TESTS),
    /** False until the project's files and package.json are known. */
    loaded: !isLoading && (packageId === null || packageFile !== undefined),
    runner,
    testFiles,
    isolated,
    run: (target: TestTarget) => void run(target),
    runCoverage: () => void run({ kind: "all" }, { coverage: true }),
    addSetup: (setup: CoverageSetup) => void addSetup(setup),
    stop,
  };
};
