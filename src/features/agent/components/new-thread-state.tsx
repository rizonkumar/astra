"use client";

import { useQuery } from "convex/react";
import { PlayIcon } from "lucide-react";
import Link from "next/link";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { StarterPrompts } from "@/features/conversations/components/starter-prompts";
import { useProjectThreads } from "@/features/conversations/hooks/use-conversations";
import {
  StackMark,
  stackLabel,
} from "@/features/templates/components/stack-mark";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useNow } from "../hooks/use-now";
import { useOpenInEditor } from "../hooks/use-open-in-editor";
import { shortRelativeTime } from "../lib/relative-time";
import { agentHref, editorHref } from "../lib/routes";

const Card = ({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) => (
  <section
    aria-label={title}
    className={cn(
      "bg-sidebar edge-paper flex flex-col gap-1 rounded-lg p-1.5",
      className,
    )}
  >
    <h2 className="label-micro px-2 pt-1.5 pb-1">{title}</h2>
    {children}
  </section>
);

const rowClass =
  "hover:bg-muted focus-visible:outline-ring flex h-8 min-w-0 items-center gap-2 rounded-sm px-2 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10";

const Muted = ({ children }: { children: React.ReactNode }) => (
  <p className="text-faint-foreground flex h-8 items-center px-2 text-xs">
    {children}
  </p>
);

const RecentFiles = ({ projectId }: { projectId: Id<"projects"> }) => {
  const files = useQuery(api.files.recentFiles, { projectId });
  const openInEditor = useOpenInEditor();
  const now = useNow();

  return (
    <Card title="Recent files">
      {files === undefined ? (
        <Skeleton className="mx-2 my-2.5 h-3 w-3/4" />
      ) : files.length === 0 ? (
        <Muted>No files yet. The agent can write the first ones.</Muted>
      ) : (
        <ul className="flex flex-col">
          {files.map((file) => (
            <li key={file._id}>
              <button
                type="button"
                onClick={() => void openInEditor(projectId, file.path)}
                className={cn(rowClass, "w-full")}
              >
                <FileTypeIcon
                  fileName={file.name}
                  className="size-3.5 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  {file.path}
                </span>
                <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
                  {shortRelativeTime(file.updatedAt, now)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

const RecentThreads = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { results, status } = useProjectThreads(projectId, 4);
  const now = useNow();

  return (
    <Card title="Recent threads">
      {status === "LoadingFirstPage" ? (
        <Skeleton className="mx-2 my-2.5 h-3 w-2/3" />
      ) : results.length === 0 ? (
        <Muted>This is the first thread in this project.</Muted>
      ) : (
        <ul className="flex flex-col">
          {results.slice(0, 4).map((thread) => (
            <li key={thread._id}>
              <Link
                href={agentHref(projectId, { thread: thread._id })}
                className={rowClass}
              >
                <span className="text-muted-foreground min-w-0 flex-1 truncate">
                  {thread.title}
                </span>
                <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
                  {shortRelativeTime(thread.updatedAt, now)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

const PreviewCard = ({ project }: { project: Doc<"projects"> }) => {
  const command = project.settings?.devCommand;
  const stack = stackLabel(project.template);
  return (
    <Card title="Preview">
      <Link href={editorHref(project._id)} className={cn(rowClass, "group")}>
        <StackMark template={project.template} className="size-3.5" />
        <span className="text-muted-foreground min-w-0 flex-1 truncate">
          {command ? (
            <>
              {stack ? `${stack} · ` : ""}
              <span className="font-mono text-[12px]">{command}</span>
            </>
          ) : (
            "No dev command yet"
          )}
        </span>
        <span className="text-faint-foreground group-hover:text-foreground flex shrink-0 items-center gap-1 text-xs transition-colors duration-(--duration-fast)">
          <PlayIcon aria-hidden className="size-3 stroke-[1.5]" />
          Open
        </span>
      </Link>
    </Card>
  );
};

/**
 * A new thread: the question, starter prompts, and what the agent will work
 * with (recent files, threads, the preview).
 */
export const NewThreadState = ({
  project,
  onPick,
}: {
  project: Doc<"projects"> | null | undefined;
  onPick: (prompt: string) => void;
}) => (
  <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center gap-8 px-4 py-10 sm:px-6">
    <div className="flex flex-col gap-2">
      <p className="label-micro flex items-center gap-3">
        <span aria-hidden className="bg-primary h-0.5 w-6" />
        New thread
      </p>
      <h1 className="font-display text-[27px] leading-tight font-semibold tracking-[-0.02em] text-balance">
        What should we build
        {project ? (
          <>
            {" "}
            in <span className="text-muted-foreground">{project.name}</span>
          </>
        ) : null}
        ?
      </h1>
      <p className="text-muted-foreground max-w-xl text-[15px] leading-relaxed">
        Agent mode plans and edits files; Ask mode only reads. Every change
        lands in Changes for review.
      </p>
    </div>

    <StarterPrompts onPick={onPick} layout="grid" />

    {project ? (
      <div className="grid gap-2 md:grid-cols-2">
        <RecentFiles projectId={project._id} />
        <div className="flex flex-col gap-2">
          <PreviewCard project={project} />
          <RecentThreads projectId={project._id} />
        </div>
      </div>
    ) : null}
  </div>
);
