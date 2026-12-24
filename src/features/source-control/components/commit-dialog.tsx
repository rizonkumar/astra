"use client";

import { format } from "date-fns";
import { ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LineText } from "@/features/agent/components/line-text";
import { parsePatch } from "@/features/pull-review/lib/patch";
import { lineChanges } from "@/lib/diff-words";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import type {
  CommitDetail,
  CommitFile,
  CommitFileStatus,
  MissingPatch,
} from "../lib/commit";
import type { CommitSummary } from "../lib/types";

const STATUS: Record<
  CommitFileStatus,
  { letter: string; label: string; className: string }
> = {
  added: { letter: "A", label: "Added", className: "text-success" },
  modified: { letter: "M", label: "Modified", className: "text-warning" },
  deleted: { letter: "D", label: "Deleted", className: "text-destructive" },
  renamed: {
    letter: "R",
    label: "Renamed",
    className: "text-muted-foreground",
  },
};

const MISSING: Record<MissingPatch, string> = {
  "too-large": "This diff is too large to show here. Open it on GitHub.",
  "no-text":
    "No text changes to show (a binary or empty file, or only a move).",
};

/** Files whose diff is open at first, when a commit has this few. */
const OPEN_FILES = 3;
const LINE_LIMIT = 500;

const Patch = ({ patch }: { patch: string }) => {
  const [all, setAll] = useState(false);
  const { rows, marks } = useMemo(() => {
    const hunks = parsePatch(patch);
    return {
      rows: hunks.flatMap((hunk) => [
        { type: "header" as const, line: null, text: hunk.header },
        ...hunk.lines,
      ]),
      marks: new Map(
        hunks.flatMap(({ lines }) => [...lineChanges(lines).marks]),
      ),
    };
  }, [patch]);
  return (
    <>
      <div className="bg-background overflow-x-auto font-mono text-[12px] leading-5">
        <div className="w-max min-w-full">
          {(all ? rows : rows.slice(0, LINE_LIMIT)).map((row, index) =>
            row.type === "header" ? (
              <div
                key={index}
                className="bg-muted/40 text-muted-foreground px-3 text-[11px] whitespace-pre"
              >
                {row.text}
              </div>
            ) : (
              <div
                key={index}
                className={cn(
                  "flex",
                  row.type === "add" && "bg-diff-add/10",
                  row.type === "del" && "bg-diff-del/10",
                )}
              >
                <span className="text-muted-foreground w-10 shrink-0 pr-1 text-right tabular-nums select-none">
                  {row.line ?? ""}
                </span>
                <span
                  role={
                    row.type === "add" || row.type === "del" ? "img" : undefined
                  }
                  aria-label={
                    row.type === "add"
                      ? "added"
                      : row.type === "del"
                        ? "removed"
                        : undefined
                  }
                  className={cn(
                    "w-4 shrink-0 text-center select-none",
                    row.type === "add" && "text-diff-add",
                    row.type === "del" && "text-diff-del",
                  )}
                >
                  {row.type === "add" ? "+" : row.type === "del" ? "−" : " "}
                </span>
                <span className="pr-4 whitespace-pre">
                  <LineText
                    text={row.text}
                    type={row.type}
                    marks={marks.get(row)}
                  />
                </span>
              </div>
            ),
          )}
        </div>
      </div>
      {!all && rows.length > LINE_LIMIT && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="m-2"
          onClick={() => setAll(true)}
        >
          Show {rows.length - LINE_LIMIT} more lines
        </Button>
      )}
    </>
  );
};

const FileRow = ({
  file,
  defaultOpen,
}: {
  file: CommitFile;
  defaultOpen: boolean;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const status = STATUS[file.status];
  const name = file.previousPath
    ? `${file.previousPath} → ${file.path}`
    : file.path;
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <li className="border-b last:border-b-0">
        <CollapsibleTrigger
          title={name}
          aria-label={`${name}, ${status.label}, ${file.additions} lines added, ${file.deletions} removed`}
          className="hover:bg-muted/60 focus-visible:outline-ring flex min-h-8 w-full items-center gap-1.5 px-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:min-h-10"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-muted-foreground size-3.5 shrink-0 stroke-[1.5]",
              open && "rotate-90",
            )}
          />
          <span
            aria-hidden
            className={cn(
              "w-3 shrink-0 text-center font-mono text-xs font-medium",
              status.className,
            )}
          >
            {status.letter}
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs">
            {name}
          </span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums">
            <span className="text-diff-add">+{file.additions}</span>{" "}
            <span className="text-diff-del">−{file.deletions}</span>
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {file.patch !== undefined ? (
            <Patch patch={file.patch} />
          ) : (
            <p className="text-muted-foreground px-3 py-2 text-xs">
              {MISSING[file.missing ?? "no-text"]}
            </p>
          )}
        </CollapsibleContent>
      </li>
    </Collapsible>
  );
};

/** One page of the commit's files; asking for more adds the next one below. */
const FilePage = ({
  projectId,
  sha,
  page,
}: {
  projectId: Id<"projects">;
  sha: string;
  page: number;
}) => {
  const commit = useGitRequest<CommitDetail>("commit", {
    projectId,
    sha,
    page: String(page),
  });
  const [more, setMore] = useState(false);

  if (commit.error) {
    return (
      <ErrorState
        size="inline"
        title="Couldn't load this commit"
        onRetry={commit.refresh}
        className="p-3"
      >
        {commit.error}
      </ErrorState>
    );
  }
  const { data } = commit;
  if (!data) {
    return (
      <ListSkeleton rows={4} className="p-3" label="Loading commit files" />
    );
  }
  return (
    <>
      {page === 1 && (
        <p className="text-muted-foreground flex flex-wrap gap-x-2 border-b px-3 py-1.5 text-[11px]">
          <span className="font-mono tabular-nums">
            <span className="text-diff-add">+{data.additions}</span>{" "}
            <span className="text-diff-del">−{data.deletions}</span>
          </span>
          {data.parents === 0 && <span>First commit</span>}
          {data.parents > 1 && (
            <span>Merge: changes against the first parent</span>
          )}
        </p>
      )}
      {data.files.length === 0 ? (
        <p className="text-muted-foreground p-3 text-xs">
          This commit changed no files.
        </p>
      ) : (
        <ul aria-label={page === 1 ? "Changed files" : "More changed files"}>
          {data.files.map((file) => (
            <FileRow
              key={file.path}
              file={file}
              defaultOpen={page === 1 && data.files.length <= OPEN_FILES}
            />
          ))}
        </ul>
      )}
      {data.nextPage !== null &&
        (more ? (
          <FilePage projectId={projectId} sha={sha} page={data.nextPage} />
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="m-2"
            onClick={() => setMore(true)}
          >
            Show more files
          </Button>
        ))}
    </>
  );
};

/** A past commit: its message, files and diffs. */
export const CommitDialog = ({
  projectId,
  commit,
  onClose,
}: {
  projectId: Id<"projects">;
  commit: CommitSummary | null;
  onClose: () => void;
}) => {
  if (!commit) return null;
  const [subject, ...body] = commit.message.split("\n");
  const details = body.join("\n").trim();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-3 max-sm:p-3 sm:max-w-3xl">
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle className="text-base break-words">{subject}</DialogTitle>
          <DialogDescription className="break-words">
            <span className="font-mono">{commit.sha.slice(0, 7)}</span> ·{" "}
            {commit.author}
            {commit.date && ` · ${format(new Date(commit.date), "PPp")}`}
          </DialogDescription>
          {details && (
            <p className="text-muted-foreground max-h-28 overflow-y-auto font-mono text-xs break-words whitespace-pre-wrap">
              {details}
            </p>
          )}
        </DialogHeader>
        <div className="min-h-32 flex-1 overflow-y-auto rounded-sm border">
          <FilePage
            key={commit.sha}
            projectId={projectId}
            sha={commit.sha}
            page={1}
          />
        </div>
        <DialogFooter>
          <Button asChild variant="outline">
            <a href={commit.url} target="_blank" rel="noopener noreferrer">
              <ExternalLinkIcon />
              Open on GitHub
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
