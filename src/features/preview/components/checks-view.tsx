"use client";

import {
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  RefreshCwIcon,
  ScanSearchIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { DESKTOP_QUERY } from "@/features/projects/components/workspace/use-is-desktop";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";
import { openFileAt, showMainView } from "@/features/workbench/lib/workspace";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  describeIssue,
  projectFile,
  type PageIssue,
} from "../lib/preview-messages";
import { usePageCheckStore } from "../store/use-page-check-store";
import { OpenPreviewButton, usePreviewShown } from "./open-preview-button";

const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

const check = () => void usePageCheckStore.getState().check();

/** Beside the tab: what was checked, and again. */
export const ChecksActions = () => {
  const { status, path, metrics, send } = usePageCheckStore();
  const checking = status === "checking";
  return (
    <>
      {status === "done" && metrics && (
        <span className="text-muted-foreground truncate px-1 text-[11px] tabular-nums @max-xl/panel:hidden">
          <span className="font-mono">{path}</span>
          {metrics.layoutShift !== null &&
            ` · layout shift ${metrics.layoutShift}`}
          {metrics.largestPaintMs !== null &&
            ` · main content after ${(metrics.largestPaintMs / 1000).toFixed(1)} s in development`}
        </span>
      )}
      <IconButton
        label="Check the page"
        className="size-6"
        disabled={!send || checking}
        disabledReason={checking ? "Checking now" : "Open the Preview first"}
        onClick={check}
      >
        <RefreshCwIcon className="size-3.5 stroke-[1.5]" />
      </IconButton>
    </>
  );
};

const IssueRow = ({
  issue,
  path,
  canFix,
  onOpenFile,
}: {
  issue: PageIssue;
  path: string;
  canFix: boolean;
  /** Null when the element's file isn't known or not in the project. */
  onOpenFile: (
    node: PageIssue["nodes"][number],
  ) => { label: string; open: () => void } | null;
}) => {
  const [open, setOpen] = useState(false);
  const Icon = issue.severity === "error" ? CircleAlertIcon : TriangleAlertIcon;
  return (
    <li>
      <div className="group hover:bg-muted/60 flex min-h-8 items-center gap-2 pr-2 pointer-coarse:min-h-10">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0",
              open && "rotate-90",
            )}
          />
          <Icon
            aria-label={issue.severity === "error" ? "Error" : "Warning"}
            className={cn(
              "size-3.5 shrink-0 stroke-[1.5]",
              issue.severity === "error" ? "text-destructive" : "text-warning",
            )}
          />
          <span className="min-w-0 break-words">{issue.title}</span>
          <span
            aria-label={`${issue.count} elements`}
            className="bg-muted text-muted-foreground shrink-0 rounded-full px-1.5 text-[11px] tabular-nums"
          >
            {issue.count}
          </span>
        </button>
        {canFix && (
          <Button
            variant="outline"
            size="xs"
            aria-label={`Fix with agent: ${issue.title}`}
            className="shrink-0 pointer-coarse:h-10"
            onClick={() =>
              askAgentToFix({
                title: `Page check: ${issue.title}`,
                request: `Fix this ${issue.kind} problem on ${path}: "${issue.title}". Change the code for every element listed, and keep the page looking the same where you can.`,
                output: describeIssue(issue, path),
              })
            }
          >
            <WrenchIcon />
            <span className="@max-lg/panel:sr-only">Fix with agent</span>
          </Button>
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-1 pb-2 pl-[50px] text-[12px]">
          <p className="text-muted-foreground pr-3">
            {issue.detail}
            {issue.url && (
              <>
                {" "}
                <a
                  href={issue.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground inline-flex items-center gap-1 underline underline-offset-2"
                >
                  Learn more
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </a>
              </>
            )}
          </p>
          <ul className="flex flex-col">
            {issue.nodes.map((node, index) => {
              const file = onOpenFile(node);
              return (
                <li
                  key={`${node.selector}:${index}`}
                  className="flex items-center gap-1 pr-2"
                >
                  <button
                    type="button"
                    title="Show in the preview"
                    onClick={() => {
                      showMainView(isDesktop(), "preview");
                      usePageCheckStore.getState().highlight(node.selector);
                    }}
                    className="hover:bg-muted focus-visible:outline-ring -ml-1.5 min-w-0 flex-1 rounded-sm px-1.5 py-1 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:py-2"
                  >
                    <code className="block truncate font-mono text-[11px]">
                      {node.html}
                    </code>
                    {node.note && (
                      <span className="text-muted-foreground block break-words">
                        {node.note}
                      </span>
                    )}
                  </button>
                  {file && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="max-w-40 shrink-0 font-mono text-[11px] pointer-coarse:h-10"
                      onClick={file.open}
                    >
                      <FileCodeIcon />
                      <span className="truncate">{file.label}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {issue.count > issue.nodes.length && (
            <p className="text-muted-foreground">
              and {issue.count - issue.nodes.length} more
            </p>
          )}
        </div>
      )}
    </li>
  );
};

/** Accessibility and speed problems of the page in the preview. */
export const ChecksView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { status, path, issues, skipped, send } = usePageCheckStore();
  const previewShown = usePreviewShown();
  const { canEdit } = useProjectAccess(projectId);
  const canFix = useAiFeatures() && canEdit;
  const { files } = useProjectPaths(projectId, issues.length > 0);
  const byPath = useMemo(
    () => new Map(files.map((file) => [file.path, file])),
    [files],
  );

  if (status === "checking") {
    return (
      <EmptyState media={<Spinner />} className="size-full py-4">
        Checking the page…
      </EmptyState>
    );
  }
  const again = send ? (
    <Button variant="outline" size="sm" onClick={check}>
      {status === "idle" ? "Check the page" : "Check again"}
    </Button>
  ) : previewShown ? undefined : (
    <OpenPreviewButton />
  );
  if (status === "failed" || skipped.length === 2) {
    return (
      <ErrorState
        title="Couldn't check the page"
        className="size-full py-4"
        action={again}
      >
        It may have reloaded, or it blocks scripts.
      </ErrorState>
    );
  }
  if (status === "idle") {
    return (
      <EmptyState
        icon={ScanSearchIcon}
        className="size-full py-4"
        action={again}
      >
        Finds accessibility and speed problems on the page in the preview.
      </EmptyState>
    );
  }
  if (issues.length === 0) {
    const where = path === "/" ? "the home page" : path;
    return (
      <EmptyState icon={CircleCheckIcon} className="size-full py-4">
        {skipped.length > 0
          ? `No problems found on ${where}, but the ${skipped[0]} check couldn't run there.`
          : `No problems found on ${where}. Automatic checks can't see everything, so try it with a keyboard too.`}
      </EmptyState>
    );
  }

  const openFile = (node: PageIssue["nodes"][number]) => {
    const file = byPath.get(projectFile(node.file) ?? "");
    if (!file) return null;
    return {
      label: node.line ? `${file.name}:${node.line}` : file.name,
      open: () =>
        openFileAt(projectId, file.id, {
          isDesktop: isDesktop(),
          target: node.line ? { line: node.line, column: 0 } : undefined,
        }),
    };
  };
  return (
    <ul
      aria-label="Page problems"
      className="divide-border/60 size-full divide-y overflow-y-auto"
    >
      {skipped.length > 0 && (
        <li className="text-muted-foreground px-3 py-1.5 text-[12px]">
          The {skipped[0]} check couldn&apos;t run on this page.
        </li>
      )}
      {issues.map((issue) => (
        <IssueRow
          key={`${path}:${issue.kind}:${issue.rule}`}
          issue={issue}
          path={path ?? "/"}
          canFix={canFix}
          onOpenFile={openFile}
        />
      ))}
    </ul>
  );
};
