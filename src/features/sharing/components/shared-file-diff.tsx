"use client";

import { useQuery } from "convex/react";
import { ChevronRightIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { LineText } from "@/features/agent/components/line-text";
import { DiffStat } from "@/features/conversations/components/changed-files";
import type { DiffLine } from "@/lib/diff";
import { lineChanges } from "@/lib/diff-words";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type {
  SharedFile,
  SharedHunk,
} from "../../../../convex/lib/threadShares";

const TYPE = { "+": "add", "-": "del", " ": "context" } as const;

const LINE = {
  "+": {
    sign: "+",
    label: "added",
    row: "bg-diff-add/10",
    text: "text-diff-add",
  },
  "-": {
    sign: "−",
    label: "removed",
    row: "bg-diff-del/10",
    text: "text-diff-del",
  },
  " ": { sign: " ", label: undefined, row: "", text: "" },
} as const;

const NO_DIFF: Record<Exclude<SharedFile["diff"], "shown">, string> = {
  hidden: "Only secrets changed, so the change isn't shown.",
  large: "This change is too large to show here.",
  missing: "The file changed again later, so this change isn't shown.",
};

const KIND = { added: "New", modified: null, deleted: "Deleted" } as const;

/** Lines of a hunk with the number each has in its file. */
const numbered = ({ oldStart, newStart, lines }: SharedHunk) => {
  let oldNo = oldStart;
  let newNo = newStart;
  return lines.map(
    (line): DiffLine & { sign: keyof typeof LINE; no: number } => {
      const sign = line[0] as keyof typeof LINE;
      const no = sign === "-" ? oldNo : newNo;
      if (sign !== "+") oldNo += 1;
      if (sign !== "-") newNo += 1;
      return { sign, no, type: TYPE[sign], text: line.slice(1) };
    },
  );
};

const Hunk = ({ hunk, first }: { hunk: SharedHunk; first: boolean }) => {
  const lines = useMemo(() => numbered(hunk), [hunk]);
  const { marks } = useMemo(() => lineChanges(lines), [lines]);
  return (
    <div
      role="rowgroup"
      className={cn(!first && "border-border/70 mt-1 border-t pt-1")}
    >
      {lines.map((line, index) => {
        const { sign, no, type, text } = line;
        return (
          <div key={index} role="row" className={cn("flex", LINE[sign].row)}>
            <span
              role="cell"
              className="text-faint-foreground w-10 shrink-0 pr-1 text-right tabular-nums select-none"
            >
              {no}
            </span>
            <span
              role="cell"
              aria-label={LINE[sign].label}
              className={cn(
                "w-4 shrink-0 text-center select-none",
                LINE[sign].text,
              )}
            >
              {LINE[sign].sign}
            </span>
            <span
              role="cell"
              className="min-w-0 flex-1 pr-2 [overflow-wrap:anywhere] whitespace-pre-wrap"
            >
              <LineText text={text} type={type} marks={marks.get(line)} />
            </span>
          </div>
        );
      })}
    </div>
  );
};

const Hunks = ({ path, hunks }: { path: string; hunks: SharedHunk[] }) => (
  <div
    role="table"
    aria-label={`Changes to ${path}`}
    className="font-mono text-[12px] leading-5"
  >
    <div role="rowgroup" className="sr-only">
      <div role="row">
        <span role="columnheader">Line</span>
        <span role="columnheader">Change</span>
        <span role="columnheader">Text</span>
      </div>
    </div>
    {hunks.map((hunk, index) => (
      <Hunk key={index} hunk={hunk} first={index === 0} />
    ))}
  </div>
);

const note = "text-muted-foreground p-3 text-[13px]";

const Diff = ({
  path,
  ...args
}: {
  token: string;
  version: number;
  order: number;
  path: string;
}) => {
  const diff = useQuery(api.threadSharing.getDiff, { ...args, path });
  if (diff === undefined) {
    return (
      <div role="status" className="flex flex-col gap-2 p-3">
        <span className="sr-only">Loading changes</span>
        <Skeleton className="h-3 w-3/5" />
        <Skeleton className="h-3 w-2/5" />
      </div>
    );
  }
  if (!diff) return <p className={note}>This change can&apos;t be shown.</p>;
  if (diff.hunks.length === 0)
    return <p className={note}>The file is empty.</p>;
  return (
    <>
      <div
        role="region"
        aria-label={`Changes to ${path}, scrollable`}
        tabIndex={0}
        className="focus-visible:outline-ring max-h-96 overflow-auto py-1 focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <Hunks path={path} hunks={diff.hunks} />
      </div>
      {diff.hiddenLines > 0 && (
        <p className="text-muted-foreground border-t px-3 py-2 text-xs">
          {diff.hiddenLines} more {diff.hiddenLines === 1 ? "line" : "lines"}{" "}
          not shown
        </p>
      )}
    </>
  );
};

/** A changed file of a shared reply; its diff loads when it is opened. */
export const SharedFileRow = ({
  token,
  version,
  order,
  file,
}: {
  token: string;
  version: number;
  order: number;
  file: SharedFile;
}) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const { path, kind, added, removed, diff } = file;
  const slash = path.lastIndexOf("/");

  return (
    <li className="border-border/70 border-t first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        className="hover:bg-muted/50 focus-visible:outline-ring flex h-8 w-full min-w-0 items-center gap-2 px-3 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
      >
        <FileTypeIcon
          fileName={path.slice(slash + 1)}
          className="size-3.5 shrink-0 grayscale"
        />
        {/* The folders give way first: the name says more. */}
        <span className="flex min-w-0 flex-1 font-mono text-xs" title={path}>
          {slash > -1 && (
            <span className="text-faint-foreground min-w-0 shrink-[9999] truncate">
              {path.slice(0, slash + 1)}
            </span>
          )}
          <span className="min-w-0 truncate">{path.slice(slash + 1)}</span>
        </span>
        {KIND[kind] && (
          <span className="text-faint-foreground shrink-0 text-[11px]">
            {KIND[kind]}
          </span>
        )}
        <DiffStat added={added} removed={removed} />
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-faint-foreground size-3.5 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast)",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <div id={panelId} className="bg-background/60 border-t">
          {diff === "shown" ? (
            <Diff token={token} version={version} order={order} path={path} />
          ) : (
            <p className={note}>{NO_DIFF[diff]}</p>
          )}
        </div>
      )}
    </li>
  );
};
