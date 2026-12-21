"use client";

import { useQuery } from "convex/react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  FilesIcon,
  GlobeIcon,
  ImageIcon,
  ListIcon,
  ScrollTextIcon,
  SquareTerminalIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { BranchPanel } from "@/features/branches/components/branch-panel";
import type { ThreadMessages } from "@/features/conversations/hooks/use-conversations";
import { formatUsage } from "@/features/conversations/lib/usage";
import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";
import { getModelLabel } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useOpenInEditor } from "../hooks/use-open-in-editor";
import { editorHref } from "../lib/routes";
import {
  useAgentUiStore,
  type OverviewView,
} from "../store/use-agent-ui-store";
import { ChangesPanel } from "./changes-panel";
import { DiffStat } from "./thread-status";

const PreviewTerminal = dynamic(
  () =>
    import("@/features/preview/components/preview-terminal").then(
      (module) => module.PreviewTerminal,
    ),
  { ssr: false },
);

const ReadOnlyCode = dynamic(
  () =>
    import("@/features/sharing/components/read-only-code").then(
      (module) => module.ReadOnlyCode,
    ),
  { ssr: false },
);

const RUN_COMMAND_TOOL = "runCommand";

type Run = { messageId: Id<"messages">; files: number; pending: number };

const TABS: { id: OverviewView; label: string; icon: ReactNode }[] = [
  { id: "summary", label: "Summary", icon: <ListIcon /> },
  { id: "changes", label: "Changes", icon: <FileDiffIcon /> },
  { id: "files", label: "Files", icon: <FilesIcon /> },
  { id: "terminal", label: "Terminal", icon: <SquareTerminalIcon /> },
  { id: "preview", label: "Preview", icon: <GlobeIcon /> },
];

const useRuntimeState = (runtime: PreviewRuntime | null) =>
  useSyncExternalStore(
    runtime?.subscribe ?? (() => () => {}),
    () => runtime?.getSnapshot() ?? null,
    () => null,
  );

/** First paragraph of a reply as plain text. */
const firstParagraph = (text: string) => {
  const paragraph =
    text
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .find((block) => block && !block.startsWith("```")) ?? "";
  return paragraph
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();
};

const Section = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) => (
  <section aria-label={title} className="flex flex-col gap-1 px-4 pt-5">
    <h3 className="text-faint-foreground flex items-center gap-1.5 text-[11.5px] font-medium">
      {title}
      {count !== undefined && (
        <span className="font-mono tabular-nums">{count}</span>
      )}
    </h3>
    {children}
  </section>
);

const Fact = ({
  label,
  align = "center",
  children,
}: {
  label: string;
  /** "start" for values that may wrap onto more lines. */
  align?: "center" | "start";
  children: ReactNode;
}) => (
  <div
    className={cn(
      "flex min-h-8 gap-3 text-[13px]",
      align === "center" ? "items-center" : "items-start",
    )}
  >
    <dt
      className={cn(
        "text-muted-foreground w-28 shrink-0 max-[420px]:w-24",
        align === "start" && "py-1.5 leading-5",
      )}
    >
      {label}
    </dt>
    <dd className="flex min-w-0 flex-1 items-center gap-2">{children}</dd>
  </div>
);

const Quiet = ({ children }: { children: ReactNode }) => (
  <span className="text-faint-foreground truncate">{children}</span>
);

/* ─────────────────────────── summary ─────────────────────────── */

const BackgroundTasks = ({
  projectId,
  onOpenTerminal,
}: {
  projectId: Id<"projects">;
  onOpenTerminal: () => void;
}) => {
  const tasks = useQuery(api.threadBoard.backgroundTasks, { projectId });
  return (
    <Section title="Background tasks" count={tasks?.length ?? 0}>
      {tasks === undefined ? (
        <Skeleton className="my-2 h-3 w-2/3" />
      ) : tasks.length === 0 ? (
        <p className="text-faint-foreground py-1 text-[13px]">
          Nothing running. Commands the agent queues show up here.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {tasks.map((task) => (
            <li key={task._id}>
              <button
                type="button"
                onClick={onOpenTerminal}
                className="hover:bg-muted/60 focus-visible:outline-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left focus-visible:outline-2"
              >
                {task.status === "running" ? (
                  <Spinner className="text-muted-foreground size-3.5" />
                ) : (
                  <ClockIcon
                    aria-label="Queued"
                    className="text-faint-foreground size-3.5"
                  />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  {task.command}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
};

const ContextUsed = ({
  projectId,
  messages,
  onOpenFile,
}: {
  projectId: Id<"projects">;
  messages: Doc<"messages">[];
  onOpenFile: (path: string) => void;
}) => {
  const rules = useQuery(api.conversations.projectRules, { projectId });
  const paths = new Set<string>();
  const images: string[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    message.context?.paths.forEach((path) => paths.add(path));
    message.context?.snippets.forEach((snippet) => paths.add(snippet.path));
    message.attachments?.forEach((image) => images.push(image.name));
  }
  const items = [
    ...(rules ?? []).map((rule) => ({
      key: `rule:${rule.path}`,
      label: rule.path,
      kind: "Rules",
      path: rule.path as string | null,
    })),
    ...[...paths].map((path) => ({
      key: `path:${path}`,
      label: path,
      kind: "File",
      path: path as string | null,
    })),
    ...images.map((name, index) => ({
      key: `image:${index}`,
      label: name,
      kind: "Image",
      path: null,
    })),
  ];

  return (
    <Section title="Context used" count={items.length}>
      {rules === undefined ? (
        <Skeleton className="my-2 h-3 w-1/2" />
      ) : items.length === 0 ? (
        <p className="text-faint-foreground py-1 text-[13px]">
          No rules or attachments. Add a .flint/rules.md or @-mention files.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                disabled={!item.path}
                onClick={() => item.path && onOpenFile(item.path)}
                className="enabled:hover:bg-muted/60 focus-visible:outline-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left focus-visible:outline-2"
              >
                {item.kind === "Rules" ? (
                  <ScrollTextIcon className="text-muted-foreground size-3.5 shrink-0" />
                ) : item.kind === "Image" ? (
                  <ImageIcon className="text-muted-foreground size-3.5 shrink-0" />
                ) : (
                  <FileTypeIcon
                    fileName={item.label}
                    className="size-3.5 shrink-0"
                  />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  {item.label}
                </span>
                <span className="text-faint-foreground shrink-0 text-[11px]">
                  {item.kind}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
};

const SummaryView = ({
  project,
  threadId,
  title,
  hideTitle = false,
  thread,
  runs,
  onTab,
  onOpenFile,
}: {
  project: Doc<"projects">;
  threadId: Id<"conversations"> | null;
  title: string | undefined;
  /** The phone sheet shows the title in its own header. */
  hideTitle?: boolean;
  thread: ThreadMessages;
  runs: Run[] | undefined;
  onTab: (tab: OverviewView) => void;
  onOpenFile: (path: string) => void;
}) => {
  const replies = thread.messages.filter((m) => m.role === "assistant");
  const lastReply = replies.at(-1);
  const lastDone = [...replies].reverse().find((m) => m.content.trim());
  const commandsRun = replies.reduce(
    (sum, reply) =>
      sum +
      (reply.toolActivity?.filter((a) => a.tool === RUN_COMMAND_TOOL).length ??
        0),
    0,
  );
  const usage = replies.reduce(
    (total, reply) =>
      reply.usage
        ? {
            inputTokens: total.inputTokens + reply.usage.inputTokens,
            outputTokens: total.outputTokens + reply.usage.outputTokens,
            costUsd:
              reply.usage.costUsd === undefined
                ? total.costUsd
                : (total.costUsd ?? 0) + reply.usage.costUsd,
          }
        : total,
    {
      inputTokens: 0,
      outputTokens: 0,
      costUsd: undefined as number | undefined,
    },
  );
  const latestRun = runs?.[0];
  const summary = lastDone ? firstParagraph(lastDone.content) : "";

  return (
    <div className="pb-6">
      {!hideTitle && (
        <div className="px-4 pt-5">
          <h2 className="font-display text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance">
            {title ?? "New thread"}
          </h2>
        </div>
      )}

      <dl className={cn("flex flex-col px-4", hideTitle ? "pt-2" : "pt-3")}>
        <Fact label="Branch">
          {project.git ? (
            <span className="flex min-w-0 items-center gap-1.5 font-mono text-[12px]">
              <span className="truncate">{project.git.branch}</span>
              <span className="text-faint-foreground">→</span>
              <span className="text-muted-foreground truncate">
                working copy
              </span>
            </span>
          ) : (
            <Quiet>No repo</Quiet>
          )}
          {threadId && <DiffStat conversationId={threadId} />}
        </Fact>
        <Fact label="Checkpoint">
          {latestRun ? (
            <button
              type="button"
              onClick={() => onTab("changes")}
              className="hover:text-foreground text-muted-foreground focus-visible:outline-ring flex min-w-0 items-center gap-1 rounded-sm text-left focus-visible:outline-2"
            >
              <span className="truncate">
                {latestRun.files} {latestRun.files === 1 ? "file" : "files"}
                {latestRun.pending > 0
                  ? ` · ${latestRun.pending} to review`
                  : " · reviewed"}
              </span>
              <ChevronRightIcon className="size-3.5 shrink-0" />
            </button>
          ) : (
            <Quiet>None yet</Quiet>
          )}
        </Fact>
        <Fact label="Commands run">
          {commandsRun > 0 ? (
            <button
              type="button"
              onClick={() => onTab("terminal")}
              className="hover:text-foreground text-muted-foreground focus-visible:outline-ring flex items-center gap-1 rounded-sm tabular-nums focus-visible:outline-2"
            >
              {commandsRun}
              <ChevronRightIcon className="size-3.5" />
            </button>
          ) : (
            <Quiet>None</Quiet>
          )}
        </Fact>
        <Fact label="Model" align="start">
          {lastReply?.modelId ? (
            <span className="flex min-w-0 flex-col gap-0.5 py-1.5">
              <span className="text-foreground font-mono text-[12px] leading-5 break-words">
                {getModelLabel(lastReply.modelId)}
              </span>
              {usage.inputTokens + usage.outputTokens > 0 && (
                <span className="text-faint-foreground font-mono text-[11px] leading-4 tabular-nums">
                  {formatUsage(usage)}
                </span>
              )}
            </span>
          ) : (
            <Quiet>Not run yet</Quiet>
          )}
        </Fact>
      </dl>

      <Section title="Agent's summary">
        {thread.isLoading ? (
          <Skeleton className="my-2 h-3 w-3/4" />
        ) : summary ? (
          <p className="text-[13px] leading-relaxed text-pretty">{summary}</p>
        ) : (
          <p className="text-faint-foreground text-[13px]">
            The agent&apos;s last reply is summed up here once it answers.
          </p>
        )}
      </Section>

      <BackgroundTasks
        projectId={project._id}
        onOpenTerminal={() => onTab("terminal")}
      />
      <ContextUsed
        projectId={project._id}
        messages={thread.messages}
        onOpenFile={onOpenFile}
      />
    </div>
  );
};

/* ──────────────────────────── files ──────────────────────────── */

type Entry = { _id: Id<"files">; name: string; type: "file" | "folder" };

const FolderEntries = ({
  projectId,
  parentId,
  depth,
  onOpen,
}: {
  projectId: Id<"projects">;
  parentId?: Id<"files">;
  depth: number;
  onOpen: (file: Entry) => void;
}) => {
  const entries = useQuery(api.files.getFolderContents, {
    projectId,
    parentId,
  });
  if (entries === undefined) {
    return (
      <Skeleton
        className="my-1.5 h-3 w-1/2"
        style={{ marginLeft: 12 + depth * 14 }}
      />
    );
  }
  return (
    <ul aria-label={depth === 0 ? "Project files" : undefined}>
      {entries.map((entry) => (
        <TreeNode
          key={entry._id}
          projectId={projectId}
          entry={entry as Entry}
          depth={depth}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
};

const TreeNode = ({
  projectId,
  entry,
  depth,
  onOpen,
}: {
  projectId: Id<"projects">;
  entry: Entry;
  depth: number;
  onOpen: (file: Entry) => void;
}) => {
  const [open, setOpen] = useState(false);
  const folder = entry.type === "folder";
  return (
    <li>
      <button
        type="button"
        aria-expanded={folder ? open : undefined}
        onClick={() => (folder ? setOpen(!open) : onOpen(entry))}
        style={{ paddingLeft: 8 + depth * 14 }}
        className="hover:bg-muted/60 focus-visible:outline-ring flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-9"
      >
        {folder ? (
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-3.5 shrink-0",
              open && "rotate-90",
            )}
          />
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        {folder ? (
          <FolderTypeIcon folderName={entry.name} className="size-4 shrink-0" />
        ) : (
          <FileTypeIcon fileName={entry.name} className="size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      </button>
      {folder && open && (
        <FolderEntries
          projectId={projectId}
          parentId={entry._id}
          depth={depth + 1}
          onOpen={onOpen}
        />
      )}
    </li>
  );
};

const FileViewer = ({
  fileId,
  onBack,
  onOpenInEditor,
}: {
  fileId: Id<"files">;
  onBack: () => void;
  onOpenInEditor: (path: string) => void;
}) => {
  const file = useQuery(api.files.getFile, { id: fileId });
  const path = useQuery(api.files.getFilePath, { id: fileId });
  const fullPath = path?.map((part) => part.name).join("/");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Back to files"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </Button>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
          {fullPath ?? file?.name}
        </span>
        {fullPath && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            onClick={() => onOpenInEditor(fullPath)}
          >
            <ExternalLinkIcon />
            Open in Editor
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto font-mono text-[12px]">
        {file === undefined ? (
          <Skeleton className="m-3 h-3 w-2/3" />
        ) : !file ? (
          <p className="text-muted-foreground p-4 text-[13px]">
            This file no longer exists.
          </p>
        ) : file.storageId ? (
          <p className="text-muted-foreground p-4 text-[13px]">
            Binary file. Open it in the Editor to view it.
          </p>
        ) : (
          <ReadOnlyCode fileName={file.name} content={file.content ?? ""} />
        )}
      </div>
    </div>
  );
};

/* ───────────────────────── terminal / preview ───────────────────────── */

const Empty = ({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col items-start gap-2 p-5">
    <span className="text-faint-foreground [&_svg]:size-5">{icon}</span>
    <p className="font-display text-[15px] font-semibold tracking-[-0.02em]">
      {title}
    </p>
    <div className="text-muted-foreground text-[13px] leading-relaxed">
      {children}
    </div>
  </div>
);

const TerminalView = ({ runtime }: { runtime: PreviewRuntime | null }) => {
  const state = useRuntimeState(runtime);
  if (!runtime) {
    return (
      <Empty icon={<TerminalIcon />} title="No commands yet">
        Commands the agent runs in your browser stream here live.
      </Empty>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-[12px]">
        {state?.agentCommand ? (
          <Spinner className="text-muted-foreground size-3.5" />
        ) : (
          <TerminalIcon className="text-faint-foreground size-3.5" />
        )}
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono">
          {state?.agentCommand ?? "Agent terminal"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          onClick={runtime.clearOutput}
        >
          Clear
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <PreviewTerminal source={runtime} />
      </div>
    </div>
  );
};

const PreviewView = ({
  runtime,
  projectId,
}: {
  runtime: PreviewRuntime | null;
  projectId: Id<"projects">;
}) => {
  const state = useRuntimeState(runtime);
  if (!state?.previewUrl) {
    return (
      <Empty icon={<GlobeIcon />} title="Preview isn't running">
        <p>
          The app runs in your browser (WebContainer). Start it from the
          Editor&apos;s Preview; it shows here while it runs.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link href={editorHref(projectId)}>Open the Editor</Link>
        </Button>
      </Empty>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[12px]">
          {state.previewUrl}
        </span>
        <Button
          asChild
          variant="ghost"
          size="icon-xs"
          aria-label="Open in new tab"
        >
          <a href={state.previewUrl} target="_blank" rel="noreferrer">
            <ExternalLinkIcon />
          </a>
        </Button>
      </div>
      <iframe
        title="Preview"
        src={state.previewUrl}
        className="min-h-0 w-full flex-1 bg-white"
      />
    </div>
  );
};

/* ──────────────────────────── panel ──────────────────────────── */

interface OverviewPanelProps {
  project: Doc<"projects">;
  threadId: Id<"conversations"> | null;
  threadTitle: string | undefined;
  thread: ThreadMessages;
  runs: Run[] | undefined;
  runId: Id<"messages"> | null;
  onRunChange: (runId: Id<"messages">) => void;
  runtime: PreviewRuntime | null;
  onClose: () => void;
  /** "sheet": the phone bottom sheet, with a title row above the tabs. */
  variant?: "panel" | "sheet";
}

/**
 * The right-hand Overview: Summary (facts, agent's summary, background
 * tasks, context), Changes, a read-only file tree, the agent terminal and
 * the live preview.
 */
export const OverviewPanel = ({
  project,
  threadId,
  threadTitle,
  thread,
  runs,
  runId,
  onRunChange,
  runtime,
  onClose,
  variant = "panel",
}: OverviewPanelProps) => {
  const sheet = variant === "sheet";
  const view = useAgentUiStore((s) => s.overviewView);
  const setView = useAgentUiStore((s) => s.setOverviewView);
  const [openFile, setOpenFile] = useState<Id<"files"> | null>(null);
  const openInEditor = useOpenInEditor();
  const runtimeState = useRuntimeState(runtime);

  const showFilePath = (path: string) =>
    void openInEditor(project._id, path, threadId ?? undefined);

  const branch = useQuery(
    api.branches.forConversation,
    threadId ? { conversationId: threadId } : "skip",
  );
  const pendingTotal =
    branch?.status === "open"
      ? branch.changes
      : (runs?.reduce((sum, run) => sum + run.pending, 0) ?? 0);

  return (
    <section
      aria-label="Overview"
      className={cn(
        "flex h-full min-h-0 w-full flex-col",
        sheet ? "bg-transparent" : "bg-sidebar",
      )}
    >
      {sheet && (
        <div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
          <h2
            title={threadTitle}
            className="min-w-0 flex-1 truncate text-[15px] font-semibold"
          >
            {threadTitle ?? "New thread"}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close overview"
            className="text-muted-foreground bg-muted/60 size-9 rounded-full"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
      )}
      <header
        className={cn(
          "flex h-11 shrink-0 items-center gap-1 px-2",
          sheet && "border-b",
        )}
      >
        <div
          role="tablist"
          aria-label="Overview"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {TABS.map((tab) => {
            const selected = tab.id === view;
            const badge =
              tab.id === "changes"
                ? pendingTotal
                : tab.id === "preview" && runtimeState?.previewUrl
                  ? "live"
                  : tab.id === "terminal" && runtimeState?.agentCommand
                    ? "busy"
                    : null;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setView(tab.id)}
                className={cn(
                  "focus-visible:outline-ring flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-9 [&_svg]:size-3.5",
                  selected
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                )}
              >
                <span className="max-[440px]:hidden">{tab.icon}</span>
                {tab.label}
                {typeof badge === "number" && badge > 0 && (
                  <span className="text-faint-foreground font-mono text-[11px] tabular-nums">
                    {badge}
                  </span>
                )}
                {badge === "busy" && (
                  <Spinner className="text-muted-foreground size-3" />
                )}
                {badge === "live" && (
                  <span
                    aria-label="Running"
                    className="bg-success size-1.5 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
        {!sheet && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close overview"
            className="text-muted-foreground pointer-coarse:size-10"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
      </header>

      <div
        role="tabpanel"
        aria-label={view}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {view === "summary" && (
          <SummaryView
            project={project}
            threadId={threadId}
            title={threadTitle}
            hideTitle={sheet}
            thread={thread}
            runs={runs}
            onTab={setView}
            onOpenFile={showFilePath}
          />
        )}
        {view === "changes" &&
          (threadId && branch ? (
            <BranchPanel
              project={project}
              branchId={branch._id}
              onOpenInEditor={showFilePath}
            />
          ) : threadId && branch === undefined ? (
            <div className="flex flex-col gap-2 p-3" aria-hidden>
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          ) : threadId ? (
            <ChangesPanel
              projectId={project._id}
              conversationId={threadId}
              runs={runs}
              runId={runId}
              onRunChange={onRunChange}
            />
          ) : (
            <Empty icon={<FileDiffIcon />} title="No changes to review">
              Files the agent creates, edits or deletes in a thread show up here
              as diffs you can keep or revert.
            </Empty>
          ))}
        {view === "files" &&
          (openFile ? (
            <FileViewer
              fileId={openFile}
              onBack={() => setOpenFile(null)}
              onOpenInEditor={showFilePath}
            />
          ) : (
            <div className="p-1.5">
              <FolderEntries
                projectId={project._id}
                depth={0}
                onOpen={(file) => setOpenFile(file._id)}
              />
            </div>
          ))}
        {view === "terminal" && <TerminalView runtime={runtime} />}
        {view === "preview" && (
          <PreviewView runtime={runtime} projectId={project._id} />
        )}
      </div>
    </section>
  );
};
