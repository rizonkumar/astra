"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  ImageIcon,
  ScrollTextIcon,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { ThreadMessages } from "@/features/conversations/hooks/use-conversations";
import { snippetRange } from "@/features/conversations/lib/context-files";
import { formatUsage, usageParts } from "@/features/conversations/lib/usage";
import { getModelLabel } from "@/lib/ai/model-ref";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../../convex/_generated/api";
import { isImageMimeType } from "../../../../../convex/lib/attachments";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import type { ReviewRun } from "../../lib/review-run";
import type { OverviewView } from "../../store/use-agent-ui-store";
import { DiffStat } from "../thread-status";

const RUN_COMMAND_TOOL = "runCommand";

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

const BackgroundTasks = ({
  projectId,
  onOpenTerminal,
}: {
  projectId: Id<"projects">;
  onOpenTerminal: () => void;
}) => {
  const tasks = useQuery(api.threadBoard.backgroundTasks, { projectId });
  let tasksBody: ReactNode = null;
  if (tasks === undefined) {
    tasksBody = <Skeleton className="my-2 h-3 w-2/3" />;
  } else if (tasks.length === 0) {
    tasksBody = (
      <p className="text-faint-foreground py-1 text-[13px]">
        Nothing running. Commands the agent queues show up here.
      </p>
    );
  } else {
    tasksBody = (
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
    );
  }
  return (
    <Section title="Background tasks" count={tasks?.length}>
      {tasksBody}
    </Section>
  );
};

const contextIcon = (item: { kind: string; label: string }) => {
  if (item.kind === "Rules") {
    return (
      <ScrollTextIcon className="text-muted-foreground size-3.5 shrink-0" />
    );
  }
  if (item.kind === "Image") {
    return <ImageIcon className="text-muted-foreground size-3.5 shrink-0" />;
  }
  return <FileTypeIcon fileName={item.label} className="size-3.5 shrink-0" />;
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
  const items = useMemo(() => {
    const paths = new Set<string>();
    const images: { storageId: string; name: string }[] = [];
    for (const message of messages) {
      if (message.role !== "user") continue;
      message.context?.paths.forEach((path) => paths.add(path));
      message.context?.snippets.forEach((snippet) => {
        // A command's output or a picked element has no file to open.
        if (snippetRange(snippet)) paths.add(snippet.path);
      });
      message.attachments?.forEach((file) => {
        if (!isImageMimeType(file.mimeType)) return;
        images.push(
          file.figma
            ? { ...file, name: `Figma frame ${file.figma.name}` }
            : file,
        );
      });
    }
    return [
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
      ...images.map((image, index) => ({
        key: `image:${index}:${image.storageId}`,
        label: image.name,
        kind: "Image",
        path: null,
      })),
    ];
  }, [messages, rules]);

  let contextBody: ReactNode = null;
  if (rules === undefined) {
    contextBody = <Skeleton className="my-2 h-3 w-1/2" />;
  } else if (items.length === 0) {
    contextBody = (
      <p className="text-faint-foreground py-1 text-[13px]">
        No rules or attachments. Add a .flint/rules.md or @-mention files.
      </p>
    );
  } else {
    contextBody = (
      <ul className="-mx-2 flex flex-col">
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              disabled={!item.path}
              onClick={() => item.path && onOpenFile(item.path)}
              className="enabled:hover:bg-muted/60 focus-visible:outline-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left focus-visible:outline-2"
            >
              {contextIcon(item)}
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
    );
  }
  return (
    <Section
      title="Context used"
      count={rules === undefined ? undefined : items.length}
    >
      {contextBody}
    </Section>
  );
};

const BranchLine = ({ from, to }: { from: string; to: string }) => (
  <span className="flex min-w-0 items-center gap-1.5 font-mono text-[12px]">
    <span className="truncate" title={from}>
      {from}
    </span>
    <span className="text-faint-foreground">→</span>
    <span className="text-muted-foreground shrink-0">{to}</span>
  </span>
);

/** "#12", which opens the issue or pull request on GitHub. */
const GithubLink = ({ number, url }: { number: number; url: string }) => (
  <a
    href={url}
    target="_blank"
    rel="noopener noreferrer"
    className="hover:text-foreground text-muted-foreground focus-visible:outline-ring flex items-center gap-1 rounded-sm font-mono text-[12px] tabular-nums focus-visible:outline-2"
  >
    #{number}
    <ExternalLinkIcon aria-label="on GitHub (new tab)" className="size-3.5" />
  </a>
);

export const SummaryView = ({
  project,
  threadId,
  title,
  issue,
  branch,
  review,
  hideTitle = false,
  thread,
  runs,
  onTab,
  onOpenFile,
}: {
  project: Doc<"projects">;
  threadId: Id<"conversations"> | null;
  title: string | undefined;
  issue: Doc<"conversations">["issue"];
  /** The branch the thread works on; null when it works on the project itself. */
  branch: FunctionReturnType<typeof api.branches.forConversation> | undefined;
  review: Doc<"conversations">["review"];
  /** The phone sheet shows the title in its own header. */
  hideTitle?: boolean;
  thread: ThreadMessages;
  runs: ReviewRun[] | undefined;
  onTab: (tab: OverviewView) => void;
  onOpenFile: (path: string) => void;
}) => {
  const { lastReply, lastDone, commandsRun, usage } = useMemo(() => {
    const replies = thread.messages.filter((m) => m.role === "assistant");
    return {
      lastReply: replies.at(-1),
      lastDone: replies.findLast((m) => m.content.trim()),
      commandsRun: replies.reduce(
        (sum, reply) =>
          sum +
          (reply.toolActivity?.filter((a) => a.tool === RUN_COMMAND_TOOL)
            .length ?? 0),
        0,
      ),
      usage: replies.flatMap(usageParts).reduce(
        (total, usage) => ({
          inputTokens: total.inputTokens + usage.inputTokens,
          outputTokens: total.outputTokens + usage.outputTokens,
          costUsd:
            usage.costUsd === undefined
              ? total.costUsd
              : (total.costUsd ?? 0) + usage.costUsd,
        }),
        {
          inputTokens: 0,
          outputTokens: 0,
          costUsd: undefined as number | undefined,
        },
      ),
    };
  }, [thread.messages]);
  const latestRun = runs?.[0];
  const summary = lastDone ? firstParagraph(lastDone.content) : "";

  let summaryBody: ReactNode = null;
  if (thread.isLoading) {
    summaryBody = <Skeleton className="my-2 h-3 w-3/4" />;
  } else if (summary) {
    summaryBody = (
      <p className="text-[13px] leading-relaxed text-pretty">{summary}</p>
    );
  } else {
    summaryBody = (
      <p className="text-faint-foreground text-[13px]">
        The agent&apos;s last reply is summed up here once it answers.
      </p>
    );
  }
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
          {branch === undefined && threadId ? (
            <Skeleton className="h-3 w-40" />
          ) : branch ? (
            <BranchLine
              from={branch.name}
              to={branch.status === "open" ? "main" : branch.status}
            />
          ) : project.git ? (
            <BranchLine from={project.git.branch} to="working copy" />
          ) : (
            <Quiet>No repository</Quiet>
          )}
          {threadId && <DiffStat conversationId={threadId} />}
        </Fact>
        {issue && (
          <Fact label="Issue">
            <GithubLink {...issue} />
          </Fact>
        )}
        {review && (
          <Fact label="Reviews">
            <GithubLink {...review} />
          </Fact>
        )}
        <Fact label="Checkpoint">
          {latestRun ? (
            <button
              type="button"
              onClick={() => onTab("changes")}
              className="hover:text-foreground text-muted-foreground focus-visible:outline-ring flex min-w-0 items-center gap-1 rounded-sm text-left focus-visible:outline-2"
            >
              <span className="truncate">
                {plural(latestRun.files, "file")}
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

      <Section title="Agent's summary">{summaryBody}</Section>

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
