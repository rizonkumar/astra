"use client";

import {
  BotIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  CirclePauseIcon,
  DatabaseIcon,
  EyeIcon,
  FilePenIcon,
  FilePlusIcon,
  FileTextIcon,
  FileXIcon,
  GlobeIcon,
  ListChecksIcon,
  PackageIcon,
  PaperclipIcon,
  SearchIcon,
  SquareTerminalIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";

import { Markdown } from "@/components/ai-elements/markdown";
import { DiffStat } from "@/features/conversations/components/changed-files";
import { PlanChecklist } from "@/features/conversations/components/plan-checklist";
import { PromptText } from "@/features/conversations/components/prompt-text";
import {
  GutterRow,
  rowButton,
  TURN_TEXT,
} from "@/features/conversations/components/turn-rows";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import type {
  SharedFile,
  SharedProposal,
  SharedReply,
  SharedTurn as Turn,
  SharedWork,
} from "../../../../convex/lib/threadShares";
import { SharedFileRow } from "./shared-file-diff";

const WORK_ICONS: Record<SharedWork["kind"], LucideIcon> = {
  read: FileTextIcon,
  search: SearchIcon,
  web: GlobeIcon,
  package: PackageIcon,
  database: DatabaseIcon,
  command: SquareTerminalIcon,
  check: ListChecksIcon,
  view: EyeIcon,
  create: FilePlusIcon,
  edit: FilePenIcon,
  delete: FileXIcon,
  question: CircleHelpIcon,
  tool: WrenchIcon,
  helper: BotIcon,
};

const CHANGE = { create: "New", edit: "Edit", delete: "Delete" } as const;

/** Rows of a file list before "Show all". */
const VISIBLE_FILES = 8;

const WorkRow = ({ item }: { item: SharedWork }) => {
  const Icon = WORK_ICONS[item.kind];
  return (
    <li>
      <GutterRow
        compact
        icon={<Icon className={cn(item.failed && "text-destructive")} />}
      >
        <p className="flex min-h-7 min-w-0 items-center gap-1.5 text-[13px]">
          <span
            className={cn(
              "shrink-0",
              item.failed ? "text-destructive" : "text-foreground/90",
            )}
          >
            {item.label}
          </span>
          {item.detail && (
            <span
              className="text-muted-foreground min-w-0 truncate"
              title={item.detail}
            >
              {item.detail}
            </span>
          )}
          {item.failed && <span className="sr-only">(failed)</span>}
        </p>
      </GutterRow>
    </li>
  );
};

/** "› 12 steps", which opens to one line for each. */
const WorkLog = ({ work }: { work: SharedWork[] }) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section aria-label="Work log" className="flex min-w-0 flex-col">
      <GutterRow
        icon={
          <ChevronRightIcon
            className={cn(
              "transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
        }
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen(!open)}
          className={cn(rowButton, "w-full")}
        >
          Worked through {plural(work.length, "step")}
        </button>
      </GutterRow>
      {open && (
        <ol id={listId} className="flex min-w-0 flex-col">
          {work.map((item, index) => (
            <WorkRow key={index} item={item} />
          ))}
        </ol>
      )}
    </section>
  );
};

const Proposal = ({ proposal }: { proposal: SharedProposal }) => (
  <section
    aria-label="Proposed plan"
    className="border-border/70 bg-muted/30 ml-6 flex min-w-0 flex-col gap-3 rounded-lg border p-3 wrap-anywhere"
  >
    <header className="flex flex-col gap-1">
      <h3 className="text-[13px] font-medium">{proposal.title}</h3>
      {proposal.summary && (
        <p className="text-muted-foreground text-[13px]">{proposal.summary}</p>
      )}
    </header>
    <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px]">
      {proposal.steps.map((step, index) => (
        <li key={index}>
          {step.title}
          {step.detail && (
            <span className="text-muted-foreground block">{step.detail}</span>
          )}
        </li>
      ))}
    </ol>
    {proposal.files.length > 0 && (
      <ul aria-label="Files" className="flex flex-col gap-1">
        {proposal.files.map((file, index) => (
          <li key={index} className="flex min-w-0 items-baseline gap-2 text-xs">
            <span className="text-faint-foreground w-10 shrink-0">
              {CHANGE[file.change]}
            </span>
            <span className="min-w-0">
              <code className="font-mono">{file.path}</code>
              {file.note && (
                <span className="text-muted-foreground block">{file.note}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    )}
  </section>
);

interface PageRef {
  token: string;
  version: number;
  order: number;
}

const Files = ({ files, ...page }: { files: SharedFile[] } & PageRef) => {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? files : files.slice(0, VISIBLE_FILES);
  const sum = (of: "added" | "removed") =>
    files.reduce((total, file) => total + (file[of] ?? 0), 0);
  return (
    <section
      aria-label="Changed files"
      className="bg-card edge-paper ml-6 min-w-0 overflow-hidden rounded-xl"
    >
      <p className="flex h-9 items-center gap-2 border-b px-3 text-[13px]">
        <span className="min-w-0 flex-1 truncate font-medium">
          Changed {plural(files.length, "file")}
        </span>
        <DiffStat added={sum("added")} removed={sum("removed")} />
      </p>
      <ul>
        {visible.map((file) => (
          <SharedFileRow key={file.path} file={file} {...page} />
        ))}
      </ul>
      {visible.length < files.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline-ring h-8 w-full border-t px-3 text-left text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
        >
          Show all {files.length} files
        </button>
      )}
    </section>
  );
};

/** How a reply ended when it didn't finish. */
const Outcome = ({ outcome, error }: SharedReply) => {
  if (outcome === "completed") return null;
  const failed = outcome === "failed";
  const Icon = failed ? CircleAlertIcon : CirclePauseIcon;
  return (
    <div
      className={cn(
        "ml-6 flex min-w-0 items-start gap-2 rounded-xl px-3 py-2.5 text-[13px]",
        failed ? "bg-destructive/8" : "bg-muted/60",
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          "mt-0.5 size-4 shrink-0 stroke-[1.5]",
          failed ? "text-destructive" : "text-muted-foreground",
        )}
      />
      <p className="min-w-0 leading-relaxed wrap-anywhere">
        <span className="font-medium">
          {failed ? "This reply failed" : "This reply was stopped"}
        </span>
        {error && <span className="text-muted-foreground block">{error}</span>}
      </p>
    </div>
  );
};

/** One prompt or reply of a shared thread. */
export const SharedTurn = ({ turn, ...page }: { turn: Turn } & PageRef) => {
  if (turn.role === "user") {
    return (
      <article
        aria-label="Prompt"
        className="flex min-w-0 flex-col items-end gap-1.5"
      >
        {turn.text && (
          <div className="bg-message text-foreground max-w-[85%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed break-words wrap-anywhere whitespace-pre-wrap">
            <PromptText text={turn.text} />
          </div>
        )}
        {turn.attachments > 0 && (
          <p className="text-muted-foreground flex items-center gap-1.5 px-1 text-xs">
            <PaperclipIcon aria-hidden className="size-3.5 stroke-[1.5]" />
            {turn.attachments === 1
              ? "1 attachment, not shared"
              : `${turn.attachments} attachments, not shared`}
          </p>
        )}
      </article>
    );
  }
  return (
    <article aria-label="Reply" className="flex min-w-0 flex-col gap-3">
      {turn.work.length > 0 && <WorkLog work={turn.work} />}
      <PlanChecklist plan={turn.plan} running={false} />
      {turn.text && (
        <div className={cn(TURN_TEXT, "min-w-0")}>
          <Markdown images={false} className="text-[13.5px]">
            {turn.text}
          </Markdown>
        </div>
      )}
      {turn.proposal && <Proposal proposal={turn.proposal} />}
      <Outcome {...turn} />
      {turn.files.length > 0 && <Files files={turn.files} {...page} />}
    </article>
  );
};
