"use client";

import {
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleMinusIcon,
  CircleXIcon,
  FlaskConicalIcon,
  PercentIcon,
  PlayIcon,
  SquareIcon,
  SquareTerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useConvex } from "convex/react";

import { EmptyState } from "@/components/empty-state";
import { FileTypeIcon } from "@/components/file-type-icon";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import {
  askAgentToFix,
  prefillAgent,
} from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { IsolationNotice } from "@/features/preview/components/isolation-notice";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { openFileAt } from "@/features/workbench/lib/workspace";
import { plural } from "@/lib/format";
import { handleTablistKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useTestRuns } from "../hooks/use-test-runs";
import { COVERAGE_PACKAGE } from "../lib/coverage-setup";
import { countTests } from "../lib/counts";
import {
  describeFailures,
  findTestLine,
  type TestCase,
  type TestFile,
  type TestStatus,
} from "../lib/report";
import { buildCommand, RUNNER_LABEL, type TestTarget } from "../lib/runners";
import { useTestStore, type TestRunState } from "../store/use-test-store";
import { CoverageView } from "./coverage-view";
import { RunProblemNotice } from "./run-problem-notice";

const ICON_CLASS = "size-3.5 shrink-0 stroke-[1.5]";

const StatusIcon = ({
  status,
  running,
}: {
  status: TestStatus | null;
  running: boolean;
}) => {
  if (running) return <Spinner className="size-3.5 shrink-0" />;
  switch (status) {
    case "passed":
      return (
        <CircleCheckIcon
          aria-label="Passed"
          className={cn(ICON_CLASS, "text-success")}
        />
      );
    case "failed":
      return (
        <CircleXIcon
          aria-label="Failed"
          className={cn(ICON_CLASS, "text-destructive")}
        />
      );
    case "skipped":
      return (
        <CircleMinusIcon
          aria-label="Skipped"
          className={cn(ICON_CLASS, "text-muted-foreground")}
        />
      );
    default:
      return (
        <CircleDashedIcon
          aria-label="Not run yet"
          className={cn(ICON_CLASS, "text-faint-foreground")}
        />
      );
  }
};

const formatDuration = (ms: number) =>
  ms < 1000
    ? `${Math.max(1, Math.round(ms))} ms`
    : `${(ms / 1000).toFixed(1)} s`;

const ROW_ACTION =
  "size-6 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 focus-visible:-outline-offset-2 pointer-coarse:size-10 pointer-coarse:opacity-100";

const SHORT_LINES = 4;

/** Why something failed; long ones open up on a click. */
const Failure = ({
  message,
  onFix,
}: {
  message: string;
  /** Absent while AI features are off or the person only views. */
  onFix?: () => void;
}) => {
  const [open, setOpen] = useState(false);
  // What went wrong comes first; where in the runner it did can wait.
  const lines = message.split("\n");
  const stack = lines.findIndex((line) => /^\s*at /.test(line));
  const short = lines
    .slice(0, stack > 0 ? Math.min(stack, SHORT_LINES) : SHORT_LINES)
    .join("\n");
  const long = short.length < message.length;
  return (
    <div className="flex flex-col items-start gap-1.5 pt-0.5 pr-2 pb-2 pl-[66px]">
      <pre
        className={cn(
          "text-muted-foreground w-full font-mono text-[11px] leading-4 break-words whitespace-pre-wrap",
          open && "max-h-64 overflow-y-auto",
        )}
      >
        {open ? message : short}
      </pre>
      {(long || onFix) && (
        <div className="flex items-center gap-1">
          {onFix && (
            <Button
              variant="outline"
              size="xs"
              className="pointer-coarse:h-10"
              onClick={onFix}
            >
              <WrenchIcon />
              Fix with agent
            </Button>
          )}
          {long && (
            <Button
              variant="ghost"
              size="xs"
              className="pointer-coarse:h-10"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? "Show less" : "Show all"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

interface RowActions {
  busy: boolean;
  canRunOne: boolean;
  isRunning: (path: string, test?: TestCase) => boolean;
  run: (target: TestTarget) => void;
  open: (path: string, test?: TestCase) => void;
  fix?: (target: TestTarget, output: string) => void;
}

const TestRow = ({
  path,
  test,
  actions,
}: {
  path: string;
  test: TestCase;
  actions: RowActions;
}) => {
  const target: TestTarget = { kind: "test", path, fullName: test.fullName };
  const { fix } = actions;
  return (
    <li>
      <div className="group/row hover:bg-muted flex h-7 items-center pr-1 pointer-coarse:h-10">
        <button
          type="button"
          onClick={() => actions.open(path, test)}
          title={test.fullName}
          className="flex h-full min-w-0 flex-1 items-center gap-2 pl-11 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 @max-xs/tests:pl-7"
        >
          <StatusIcon
            status={test.status}
            running={actions.isRunning(path, test)}
          />
          {/* In a narrow panel only the test's own name shows, over the room of
              the run button until that shows. The tooltip has the full name. */}
          <span className="flex min-w-0 flex-1 whitespace-pre @max-xs/tests:pointer-fine:group-[:not(:hover,:focus-within)]/row:-mr-6">
            {test.suites.length > 0 && (
              <>
                <span className="text-muted-foreground min-w-0 shrink-[1000] truncate @max-xs/tests:hidden">
                  {test.suites.join(" › ")}
                </span>
                <span className="text-muted-foreground shrink-0 @max-xs/tests:hidden">
                  {" › "}
                </span>
              </>
            )}
            <span className="min-w-0 truncate">{test.title}</span>
          </span>
          {test.durationMs !== null && test.status !== "skipped" && (
            <span className="text-faint-foreground shrink-0 font-mono text-[10.5px] tabular-nums @max-xs/tests:hidden">
              {formatDuration(test.durationMs)}
            </span>
          )}
        </button>
        {actions.canRunOne && (
          <IconButton
            label={`Run ${test.title}`}
            className={ROW_ACTION}
            disabled={actions.busy}
            onClick={() => actions.run(target)}
          >
            <PlayIcon className="size-3.5" />
          </IconButton>
        )}
      </div>
      {test.status === "failed" && test.message && (
        <Failure
          message={test.message}
          onFix={
            fix &&
            (() => fix(target, `${path} › ${test.fullName}\n${test.message}`))
          }
        />
      )}
    </li>
  );
};

const FileRow = ({
  path,
  result,
  collapsed,
  onToggle,
  actions,
}: {
  path: string;
  result: TestFile | undefined;
  collapsed: boolean;
  onToggle: () => void;
  actions: RowActions;
}) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const folder = path.slice(0, -name.length - 1);
  const target: TestTarget = { kind: "file", path };
  const { fix } = actions;
  const expandable = Boolean(result?.tests.length || result?.message);
  const open = expandable && !collapsed;
  return (
    <li className="[contain-intrinsic-size:auto_28px] [content-visibility:auto]">
      <div className="group/row hover:bg-muted flex h-7 items-center pr-1 pointer-coarse:h-10">
        <button
          type="button"
          // Before the first run there is nothing to unfold: open the file.
          aria-expanded={expandable ? open : undefined}
          onClick={expandable ? onToggle : () => actions.open(path)}
          title={path}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-1 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0",
              open && "rotate-90",
              !expandable && "invisible",
            )}
          />
          <StatusIcon
            status={result?.status ?? null}
            running={actions.isRunning(path)}
          />
          <FileTypeIcon fileName={name} className="size-4 shrink-0" />
          <span className="shrink-0">{name}</span>
          <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px]">
            {folder}
          </span>
        </button>
        <IconButton
          label={`Run ${name}`}
          className={ROW_ACTION}
          disabled={actions.busy}
          onClick={() => actions.run(target)}
        >
          <PlayIcon className="size-3.5" />
        </IconButton>
      </div>
      {open && result && (
        <>
          {result.message && (
            <Failure
              message={result.message}
              onFix={fix && (() => fix(target, `${path}\n${result.message}`))}
            />
          )}
          <ul>
            {result.tests.map((test) => (
              <TestRow
                key={test.id}
                path={path}
                test={test}
                actions={actions}
              />
            ))}
          </ul>
        </>
      )}
    </li>
  );
};

const SETUP_PROMPT =
  "Set up Vitest for this project: add it to package.json with a test script, and write a few tests for the most important code. Run them to check they pass.";
const WRITE_PROMPT =
  "Write tests for the most important code in this project, using the test runner it already has. Run them to check they pass.";

const VIEWS: { id: TestRunState["view"]; label: string }[] = [
  { id: "tests", label: "Results" },
  { id: "coverage", label: "Coverage" },
];
const tabId = (id: string) => `tests-tab-${id}`;
const VIEW_PANEL_ID = "tests-view";

const showOutput = () => useWorkspaceStore.getState().openPanel("output");

/** The project's tests: run all, a file or one, and see what failed. */
export const TestsPanel = ({
  projectId,
  isDesktop,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => {
  const convex = useConvex();
  const { canEdit } = useProjectAccess(projectId);
  const canAsk = useAiFeatures() && canEdit;
  const viewingBranch = useEditorBranch(projectId) !== null;
  const {
    files,
    running,
    waiting,
    problem,
    view,
    activity,
    coverage,
    coverageProblem,
    setup,
    loaded,
    runner,
    testFiles,
    isolated,
    run,
    runCoverage,
    addSetup,
    stop,
  } = useTestRuns(projectId);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const counts = useMemo(() => countTests(files), [files]);
  // Files the runner reported that don't look like tests count too.
  const rows = useMemo(() => {
    const byPath = new Map<string, TestFile | undefined>(
      testFiles.map(({ path }) => [path, undefined]),
    );
    for (const file of files) byPath.set(file.path, file);
    return [...byPath].sort(([a], [b]) => a.localeCompare(b));
  }, [testFiles, files]);

  const open = async (path: string, test?: TestCase) => {
    const file = testFiles.find((item) => item.path === path);
    if (!file) return;
    let line = test?.line ?? null;
    if (test && !line) {
      const doc = await convex.query(api.files.getFile, { id: file.id });
      line = findTestLine(doc?.content ?? "", test.title);
    }
    openFileAt(projectId, file.id, {
      isDesktop,
      target: line ? { line, column: 0 } : undefined,
    });
  };

  const header = (
    <header className="flex h-9 shrink-0 items-center gap-0.5 border-b pr-1 pl-3">
      <h2 className="label-micro flex-1">Tests</h2>
      {runner && isolated && (
        <>
          {canAsk && counts.failed > 0 && !running && (
            <IconButton
              label="Fix failing tests with agent"
              onClick={() =>
                askAgentToFix({
                  title: buildCommand(runner, { kind: "all" }).label,
                  output: describeFailures(files),
                })
              }
            >
              <WrenchIcon />
            </IconButton>
          )}
          {isDesktop && (
            <IconButton label="Show output" onClick={showOutput}>
              <SquareTerminalIcon />
            </IconButton>
          )}
          {running ? (
            <IconButton label="Stop" onClick={stop}>
              <SquareIcon />
            </IconButton>
          ) : (
            <IconButton
              label="Run with coverage"
              disabled={rows.length === 0}
              disabledReason="There are no tests yet"
              onClick={runCoverage}
            >
              <PercentIcon />
            </IconButton>
          )}
          {!running && (
            <IconButton
              label="Run all tests"
              disabled={rows.length === 0}
              disabledReason="There are no tests yet"
              onClick={() => run({ kind: "all" })}
            >
              <PlayIcon />
            </IconButton>
          )}
        </>
      )}
    </header>
  );

  const shell = (body: React.ReactNode) => (
    <section aria-label="Tests" className="bg-sidebar flex size-full flex-col">
      {header}
      {body}
    </section>
  );

  if (!loaded) return shell(<ListSkeleton rows={5} className="px-4 py-2" />);
  if (!runner) {
    return shell(
      <EmptyState
        icon={FlaskConicalIcon}
        title="No tests set up"
        action={
          canAsk && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => prefillAgent(SETUP_PROMPT)}
            >
              Set up with agent
            </Button>
          )
        }
      >
        Add Vitest, Jest or a{" "}
        <code className="font-mono whitespace-nowrap">node --test</code> script
        to package.json and your tests show here.
      </EmptyState>,
    );
  }
  if (!isolated) return shell(<IsolationNotice />);
  if (rows.length === 0 && !problem) {
    return shell(
      <EmptyState
        icon={FlaskConicalIcon}
        title="No test files yet"
        action={
          canAsk && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => prefillAgent(WRITE_PROMPT)}
            >
              Write tests with agent
            </Button>
          )
        }
      >
        This project uses {RUNNER_LABEL[runner.id]}. Files named{" "}
        <code className="font-mono">*.test.*</code> or{" "}
        <code className="font-mono">*.spec.*</code> show here.
      </EmptyState>,
    );
  }

  const actions: RowActions = {
    busy: running !== null,
    canRunOne: runner.id !== "node",
    isRunning: (path, test) => {
      if (!running) return false;
      if (running.kind === "all") return true;
      if (running.path !== path) return false;
      return (
        running.kind === "file" || !test || running.fullName === test.fullName
      );
    },
    run,
    open: (path, test) => void open(path, test),
    fix: canAsk
      ? (target, output) =>
          askAgentToFix({ title: buildCommand(runner, target).label, output })
      : undefined,
  };

  const summary = () => {
    if (running) {
      if (waiting) return "Getting the project ready…";
      if (activity === "install") return `Adding ${COVERAGE_PACKAGE}…`;
      return activity === "coverage"
        ? "Running tests with coverage…"
        : "Running tests…";
    }
    const parts = [
      counts.failed > 0 && `${counts.failed} failed`,
      counts.passed > 0 && `${counts.passed} passed`,
      counts.skipped > 0 && `${counts.skipped} skipped`,
    ].filter(Boolean);
    return parts.length > 0
      ? parts.join(" · ")
      : `${plural(rows.length, "file")} · ${RUNNER_LABEL[runner.id]}`;
  };

  const results = (
    <>
      {problem && !running && (
        <RunProblemNotice
          title="The tests couldn't run"
          output={problem.output}
          onFix={canAsk ? () => askAgentToFix(problem) : undefined}
        />
      )}
      <ul aria-label="Test files" className="@container/tests">
        {rows.map(([path, result]) => (
          <FileRow
            key={path}
            path={path}
            result={result}
            collapsed={collapsed.has(path)}
            onToggle={() =>
              setCollapsed((current) => {
                const next = new Set(current);
                if (!next.delete(path)) next.add(path);
                return next;
              })
            }
            actions={actions}
          />
        ))}
      </ul>
    </>
  );

  return shell(
    <>
      <div
        role="tablist"
        aria-label="Tests views"
        onKeyDown={handleTablistKeyDown}
        className="flex shrink-0 gap-0.5 px-2 pt-2"
      >
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            id={tabId(id)}
            type="button"
            role="tab"
            aria-selected={view === id}
            aria-controls={VIEW_PANEL_ID}
            tabIndex={view === id ? 0 : -1}
            onClick={() =>
              useTestStore.getState().update(projectId, { view: id })
            }
            className={cn(
              "flex h-7 items-center rounded-sm px-2 text-[12px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10 pointer-coarse:px-3",
              view === id
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id={VIEW_PANEL_ID}
        role="tabpanel"
        aria-labelledby={tabId(view)}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2"
      >
        <p
          role="status"
          className="text-muted-foreground flex items-start gap-1.5 px-3 pt-2 pb-1 text-[11.5px] tabular-nums"
        >
          {/* The rows of the results show it themselves. */}
          {running && view === "coverage" && (
            <Spinner aria-hidden className="mt-px size-3.5 shrink-0" />
          )}
          <span className="min-w-0">
            {summary()}
            {viewingBranch && " · on main, not the branch you're viewing"}
          </span>
        </p>
        {view === "tests" ? (
          results
        ) : (
          <CoverageView
            projectId={projectId}
            isDesktop={isDesktop}
            running={running !== null}
            coverage={coverage}
            problem={coverageProblem}
            setup={setup}
            canEdit={canEdit}
            canAsk={canAsk}
            canRun={rows.length > 0}
            onRun={runCoverage}
            onAddSetup={addSetup}
          />
        )}
      </div>
    </>,
  );
};
