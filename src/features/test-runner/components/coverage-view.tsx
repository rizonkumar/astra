"use client";

import {
  ArrowDownUpIcon,
  EyeIcon,
  EyeOffIcon,
  PackagePlusIcon,
  PenLineIcon,
  PercentIcon,
} from "lucide-react";
import { useConvex, useQuery } from "convex/react";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { openFileAt } from "@/features/workbench/lib/workspace";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  COVERAGE_ORDERS,
  firstLine,
  formatPercent,
  isOutdated,
  sortCoverage,
  totalOf,
  type CoverageOrder,
  type FileCoverage,
} from "../lib/coverage";
import type { CoverageSetup } from "../lib/coverage-setup";
import { askForTests, canWriteTestsFor } from "../lib/write-tests";
import type { TestRunState } from "../store/use-test-store";
import { RunProblemNotice } from "./run-problem-notice";

/** Rows shown at first, and added by each "Show more". */
const PAGE = 200;

const plural = (count: number, one: string) =>
  `${count.toLocaleString()} ${one}${count === 1 ? "" : "s"}`;

const SetupNotice = ({
  setup,
  canEdit,
  onAdd,
}: {
  setup: CoverageSetup;
  canEdit: boolean;
  onAdd: () => void;
}) => (
  <div className="bg-muted/50 mx-2 mb-2 flex flex-col items-start gap-2 rounded-sm p-2 text-[13px]">
    <p>Coverage needs one more package</p>
    <p className="text-muted-foreground text-xs leading-5">
      {setup.hasV8 &&
        "This project has @vitest/coverage-v8, which can't measure anything in the browser. "}
      <code className="text-foreground font-mono text-[11px] break-all">
        {setup.name}@{setup.version}
      </code>{" "}
      matches your Vitest.{" "}
      {canEdit
        ? "Adding it changes package.json, and the lockfile if you have one."
        : "Someone who can edit this project can add it."}
    </p>
    {canEdit && (
      <Button
        variant="outline"
        size="xs"
        className="pointer-coarse:h-10"
        onClick={onAdd}
      >
        <PackagePlusIcon />
        Add and run
      </Button>
    )}
  </div>
);

const CoverageRow = ({
  file,
  outdated,
  onOpen,
  onWriteTests,
}: {
  file: FileCoverage;
  outdated: boolean;
  onOpen: () => void;
  onWriteTests?: () => void;
}) => {
  const { path, lines } = file;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const folder = path.slice(0, -name.length - 1);
  const left = lines.total - lines.covered;
  const about = [
    path,
    `${formatPercent(lines)} covered`,
    left > 0 && `${plural(left, "line")} not covered`,
    outdated && "edited since",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li className="group/row hover:bg-muted flex h-7 items-center pr-1 [contain-intrinsic-size:auto_28px] [content-visibility:auto] pointer-coarse:h-10 pointer-coarse:[contain-intrinsic-size:auto_40px]">
      <button
        type="button"
        onClick={onOpen}
        title={about}
        aria-label={about}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-3 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <FileTypeIcon fileName={name} className="size-4 shrink-0" />
        <span className="max-w-[70%] min-w-0 truncate">{name}</span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px]">
          {folder}
        </span>
        {outdated && (
          <span className="text-faint-foreground shrink-0 text-[11px]">
            Edited
          </span>
        )}
        <span className="text-muted-foreground w-10 shrink-0 text-right font-mono text-[11px] tabular-nums">
          {formatPercent(lines)}
        </span>
      </button>
      {onWriteTests ? (
        <IconButton
          label={`Write tests for ${name}`}
          className="size-6 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 focus-visible:-outline-offset-2 pointer-coarse:size-10 pointer-coarse:opacity-100"
          onClick={onWriteTests}
        >
          <PenLineIcon className="size-3.5" />
        </IconButton>
      ) : (
        <span aria-hidden className="size-6 shrink-0 pointer-coarse:size-10" />
      )}
    </li>
  );
};

/** What the marks in the editor mean; their shapes as well as colours. */
const Legend = () => (
  <ul
    aria-label="Marks in the editor"
    className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 px-3 pt-1 pb-2 text-[11px]"
  >
    <li className="flex items-center gap-1.5">
      <span aria-hidden className="bg-muted-foreground size-1.5 rounded-full" />
      Covered
    </li>
    <li className="flex items-center gap-1.5">
      <span
        aria-hidden
        className="text-warning size-2 rounded-full border border-current bg-[linear-gradient(90deg,currentColor_50%,transparent_0)]"
      />
      Partly
    </li>
    <li className="flex items-center gap-1.5">
      <span aria-hidden className="text-destructive text-sm leading-none">
        ×
      </span>
      Not covered
    </li>
  </ul>
);

interface CoverageViewProps extends Pick<TestRunState, "coverage" | "setup"> {
  projectId: Id<"projects">;
  isDesktop: boolean;
  running: boolean;
  problem: TestRunState["coverageProblem"];
  canEdit: boolean;
  /** AI features are on and the person may edit. */
  canAsk: boolean;
  /** The project has tests. */
  canRun: boolean;
  onRun: () => void;
  onAddSetup: (setup: CoverageSetup) => void;
}

const Report = ({
  projectId,
  isDesktop,
  coverage,
  canAsk,
}: Pick<CoverageViewProps, "projectId" | "isDesktop" | "canAsk"> & {
  coverage: NonNullable<CoverageViewProps["coverage"]>;
}) => {
  const convex = useConvex();
  const [order, setOrder] = useState<CoverageOrder>("least");
  const [shown, setShown] = useState(PAGE);
  const marks = useEditorPreferences((store) => store.coverage);
  // The run that measured this already keeps the files loaded.
  const docs = useQuery(api.files.getFiles, { projectId });

  const { files, measuredAt } = coverage;
  const sorted = useMemo(() => sortCoverage(files, order), [files, order]);
  /** By file: whether its text changed. Deleted files are missing. */
  const outdated = useMemo(() => {
    if (!docs) return null;
    const measured = new Map(files.map((file) => [file.id, file]));
    return new Map(
      docs.flatMap(({ _id, content, updatedAt }) => {
        const file = measured.get(_id);
        if (!file) return [];
        // Comparing every text on each save would be slow in a big project.
        const same = file.text !== null && file.updatedAt === updatedAt;
        return [[_id, !same && isOutdated(file, content ?? "")] as const];
      }),
    );
  }, [docs, files]);
  const lines = totalOf(files, "lines");
  const edited = outdated ? [...outdated.values()].filter(Boolean).length : 0;
  const deleted = outdated ? files.length - outdated.size : 0;
  const changed = [
    edited > 0 && `${plural(edited, "file")} edited`,
    deleted > 0 && `${plural(deleted, "file")} deleted`,
  ].filter(Boolean);
  const rows = outdated ? sorted.filter(({ id }) => outdated.has(id)) : sorted;

  return (
    <>
      <div className="flex flex-col gap-1.5 px-3 pt-1 pb-2">
        <p className="flex items-baseline gap-1.5">
          <span className="font-display text-xl font-semibold tabular-nums">
            {formatPercent(lines)}
          </span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {lines.covered.toLocaleString()} of {plural(lines.total, "line")}
          </span>
        </p>
        <Progress
          aria-label="Lines covered"
          value={Math.floor((lines.covered / lines.total) * 100)}
          className="h-1"
        />
        <p className="text-muted-foreground text-[11.5px] tabular-nums">
          Branches {formatPercent(totalOf(files, "branches"))} · Functions{" "}
          {formatPercent(totalOf(files, "functions"))}
        </p>
        <p className="text-muted-foreground text-[11.5px] tabular-nums">
          Measured at{" "}
          {new Date(measuredAt).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
          {changed.length > 0 && `. Out of date: ${changed.join(", ")}.`}
        </p>
      </div>
      <div className="flex items-center gap-1 pr-1 pl-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              aria-label={`Sort: ${COVERAGE_ORDERS[order]}`}
              className="text-muted-foreground pointer-coarse:h-10"
            >
              <ArrowDownUpIcon />
              {COVERAGE_ORDERS[order]}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={order}
              onValueChange={(value) => setOrder(value as CoverageOrder)}
            >
              {Object.entries(COVERAGE_ORDERS).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="flex-1" />
        <IconButton
          label="Marks in the editor"
          pressed={marks}
          className="pointer-coarse:size-10"
          onClick={() =>
            useEditorPreferences.getState().togglePreference("coverage")
          }
        >
          {marks ? <EyeIcon /> : <EyeOffIcon />}
        </IconButton>
      </div>
      {marks && <Legend />}
      <ul aria-label="Files by coverage">
        {rows.slice(0, shown).map((file) => {
          const old = outdated?.get(file.id) ?? file.text === null;
          return (
            <CoverageRow
              key={file.id}
              file={file}
              outdated={old}
              onOpen={() => {
                const line = old ? null : firstLine(file.missed);
                openFileAt(projectId, file.id, {
                  isDesktop,
                  target: line ? { line, column: 0 } : undefined,
                });
              }}
              onWriteTests={
                canAsk && canWriteTestsFor(file.path)
                  ? () => void askForTests(convex, projectId, file.id)
                  : undefined
              }
            />
          );
        })}
      </ul>
      {rows.length > shown && (
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground mx-2 mt-1 shrink-0 self-start pointer-coarse:h-10"
          onClick={() => setShown(shown + PAGE)}
        >
          Show more ({(rows.length - shown).toLocaleString()} left)
        </Button>
      )}
    </>
  );
};

/** How much of the project its tests run: the total and each file. */
export const CoverageView = ({
  projectId,
  isDesktop,
  running,
  coverage,
  problem,
  setup,
  canEdit,
  canAsk,
  canRun,
  onRun,
  onAddSetup,
}: CoverageViewProps) => {
  const idle = !running;
  return (
    <>
      {idle && problem && (
        <RunProblemNotice
          title="Coverage couldn't be measured"
          output={problem.output}
          onFix={
            canAsk && problem.fixable ? () => askAgentToFix(problem) : undefined
          }
        >
          {/* Without a fix, the same run gives the same answer. */}
          {problem.fixable && (
            <Button
              variant="ghost"
              size="xs"
              className="pointer-coarse:h-10"
              onClick={onRun}
            >
              Try again
            </Button>
          )}
        </RunProblemNotice>
      )}
      {idle && setup && (
        <SetupNotice
          setup={setup}
          canEdit={canEdit}
          onAdd={() => onAddSetup(setup)}
        />
      )}
      {coverage && (
        <Report
          projectId={projectId}
          isDesktop={isDesktop}
          coverage={coverage}
          canAsk={canAsk}
        />
      )}
      {idle && !coverage && !problem && !setup && (
        <EmptyState
          icon={PercentIcon}
          title="No coverage yet"
          action={
            canRun && (
              <Button variant="outline" size="sm" onClick={onRun}>
                Run with coverage
              </Button>
            )
          }
        >
          Run the tests with coverage to see which lines they reach.
        </EmptyState>
      )}
    </>
  );
};
