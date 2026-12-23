"use client";

import {
  BookTextIcon,
  DatabaseIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  EyeIcon,
  FilePenIcon,
  FilePlusIcon,
  FileTextIcon,
  FileXIcon,
  FolderPlusIcon,
  GitPullRequestIcon,
  GlobeIcon,
  ImageDownIcon,
  ListChecksIcon,
  ListTreeIcon,
  MessageSquareIcon,
  SearchIcon,
  PackageIcon,
  SquareTerminalIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { McpActivityRow } from "@/features/mcp/components/mcp-activity-row";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { splitSummary, summarizeWorkLog, WRITE_TOOLS } from "../lib/work-log";
import type { ToolActivityItem } from "../types";
import { FileChip } from "./changed-files";
import { CommandRow } from "./command-block";
import type { ChangedFile } from "./timeline-context";
import { GutterRow, rowButton } from "./turn-rows";

/** The once-per-run "Read my rules" / "Read project rules" entry. */
const READ_RULES_TOOL = "readRules";

/** Each tool's glyph in the icon gutter. */
const TOOL_ICONS: Record<string, LucideIcon> = {
  readRules: BookTextIcon,
  updateRules: BookTextIcon,
  listFiles: ListTreeIcon,
  readFiles: FileTextIcon,
  searchFiles: SearchIcon,
  searchByMeaning: SearchIcon,
  searchWeb: GlobeIcon,
  scrapeUrls: GlobeIcon,
  npmVersions: PackageIcon,
  describeDatabase: DatabaseIcon,
  queryDatabase: DatabaseIcon,
  changeDatabase: DatabaseIcon,
  runCommand: SquareTerminalIcon,
  checkCode: ListChecksIcon,
  viewPreview: EyeIcon,
  createFiles: FilePlusIcon,
  updateFile: FilePenIcon,
  renameFile: FilePenIcon,
  deleteFiles: FileXIcon,
  createFolder: FolderPlusIcon,
  saveFigmaImages: ImageDownIcon,
  askUser: CircleHelpIcon,
  readPullRequest: GitPullRequestIcon,
  readPullFile: FileTextIcon,
  commentOnPull: MessageSquareIcon,
};

/** Paths read as their file name; the full path stays in the tooltip. */
const shortenPaths = (text: string) =>
  text
    .split(" ")
    .map((word) =>
      word.includes("/") && !word.includes("://")
        ? word.replace(/,$/, "").slice(word.lastIndexOf("/") + 1) +
          (word.endsWith(",") ? "," : "")
        : word,
    )
    .join(" ");

const ActivityRow = ({
  item,
  live,
  files,
  onOpenFile,
}: {
  item: ToolActivityItem;
  live: boolean;
  files: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
}) => {
  if (item.mcp) {
    return <McpActivityRow item={{ ...item, mcp: item.mcp }} live={live} />;
  }
  const Icon = TOOL_ICONS[item.tool] ?? WrenchIcon;
  if (item.commandId) {
    return (
      <GutterRow icon={<Icon />}>
        <CommandRow
          commandId={item.commandId}
          fallback={item.summary}
          live={live}
        />
      </GutterRow>
    );
  }

  const failed = item.status === "error";
  const { verb, object } = splitSummary(item.summary);
  const chips =
    !failed && WRITE_TOOLS.has(item.tool)
      ? (item.paths ?? [])
          .map((path) => files.find((file) => file.path === path))
          .filter((file): file is ChangedFile => file !== undefined)
      : [];

  return (
    <GutterRow icon={<Icon className={cn(failed && "text-destructive")} />}>
      <div
        className={cn(
          "flex min-h-7 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 py-0.5 text-[13px] pointer-coarse:min-h-10",
          live && "live-tool-shine",
        )}
      >
        <span
          className={cn(
            "shrink-0",
            failed ? "text-destructive" : "text-foreground/90",
          )}
        >
          {verb}
        </span>
        {chips.length > 0 ? (
          chips.map((file) => (
            <FileChip
              key={file._id}
              file={file}
              onOpen={onOpenFile ? () => onOpenFile(file._id) : undefined}
            />
          ))
        ) : (
          <span
            className="text-muted-foreground min-w-0 flex-1 truncate"
            title={object}
          >
            {/* A search query isn't a path, even with a slash in it. */}
            {item.tool === "searchWeb" ? object : shortenPaths(object)}
          </span>
        )}
        {failed && (
          <span className="text-faint-foreground shrink-0">failed</span>
        )}
      </div>
    </GutterRow>
  );
};

/**
 * What the agent did for one reply, as plain rows: the tool's glyph in the
 * icon gutter, a brighter verb and a muted object ("Read App.tsx", "Ran npm
 * test"), edits as file chips with their line counts. The summary row above
 * them ("Read 3 files · Edited 1 file") folds the rows; nothing is indented
 * past the content edge except a command's output.
 */
export const WorkLog = ({
  activity,
  running,
  files = [],
  onOpenFile,
  defaultOpen = true,
}: {
  activity: ToolActivityItem[];
  running: boolean;
  files?: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
  defaultOpen?: boolean;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  if (activity.length === 0) return null;

  const summary = summarizeWorkLog(activity) || activity[0].summary;
  // The rules a run read are logged once and already lead the summary line
  // ("Read my rules · Saved 1 rule"), so they get no row of their own.
  const rows = activity
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.tool !== READ_RULES_TOOL);

  if (rows.length === 0) {
    return (
      <section aria-label="Work log" className="flex min-w-0 flex-col">
        <GutterRow icon={<BookTextIcon />}>
          <p className="text-muted-foreground flex h-7 items-center text-[13px] pointer-coarse:h-10">
            <span className="truncate">{summary}</span>
          </p>
        </GutterRow>
      </section>
    );
  }

  return (
    <section aria-label="Work log" className="flex min-w-0 flex-col">
      <GutterRow icon={<WrenchIcon />}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={rowButton}
        >
          <span className="truncate tabular-nums">{summary}</span>
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/sum:opacity-100 group-focus-visible/sum:opacity-100",
              open && "rotate-90",
            )}
          />
        </button>
      </GutterRow>
      {open && (
        <ol className="flex min-w-0 flex-col">
          {rows.map(({ item, index }) => (
            <li key={index} className="min-w-0">
              <ActivityRow
                item={item}
                live={running && index === activity.length - 1}
                files={files}
                onOpenFile={onOpenFile}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
