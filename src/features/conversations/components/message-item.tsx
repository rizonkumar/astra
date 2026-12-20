"use client";

import {
  CircleAlertIcon,
  FileDiffIcon,
  MessageCircleQuestionIcon,
  RotateCcwIcon,
} from "lucide-react";

import { CopyButton } from "@/components/ai-elements/copy-button";
import { Markdown } from "@/components/ai-elements/markdown";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getModelLabel } from "@/lib/ai/model-ref";

import { describeUsage, formatUsage } from "../lib/usage";
import { changedPaths } from "../lib/work-log";
import type { Message } from "../types";
import { ContextChip, snippetLabel } from "./context-chip";
import { MessageImages } from "./message-attachments";
import { PlanChecklist } from "./plan-checklist";
import { WorkLog } from "./work-log";

export const UserMessage = ({ message }: { message: Message }) => {
  const context = message.context;
  const hasContext =
    context && (context.paths.length > 0 || context.snippets.length > 0);

  return (
    <div className="flex flex-col items-stretch gap-1.5">
      {message.content && (
        <div className="border-border bg-card text-foreground rounded-sm border px-3 py-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap">
          {message.content}
        </div>
      )}
      {message.attachments && message.attachments.length > 0 && (
        <MessageImages
          messageId={message._id}
          attachments={message.attachments}
        />
      )}
      {(hasContext || message.mode === "ask") && (
        <ul aria-label="Attached context" className="flex flex-wrap gap-1">
          {message.mode === "ask" && (
            <li className="text-muted-foreground flex h-6 items-center gap-1 px-1 text-[11px]">
              <MessageCircleQuestionIcon aria-hidden className="size-3" />
              Ask mode
            </li>
          )}
          {context?.paths.map((path) => (
            <li key={path}>
              <ContextChip kind="file" label={path} title={path} />
            </li>
          ))}
          {context?.snippets.map((snippet, index) => (
            <li key={index}>
              <ContextChip
                kind="snippet"
                label={snippetLabel(snippet)}
                title={`Selection in ${snippet.path}`}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface AssistantMessageProps {
  message: Message;
  /** Retry is offered only on the latest reply so history stays coherent. */
  onRetry?: () => void;
  retrying?: boolean;
  /** Opens the review of the files this reply changed. */
  onReview?: () => void;
  /** The reply whose changes are open in the review panel. */
  reviewing?: boolean;
}

/** An agent reply, marked with the tide AI accent. */
export const AssistantMessage = ({
  message,
  onRetry,
  retrying,
  onReview,
  reviewing,
}: AssistantMessageProps) => {
  const running = message.status === "processing";
  const activity = message.toolActivity ?? [];
  const content = message.content.trim();
  const changed = changedPaths(activity).length;
  const canRetry =
    onRetry && (message.status === "failed" || message.status === "cancelled");
  const usage = running ? undefined : message.usage;

  return (
    <article aria-label="Flint reply" className="flex min-w-0 flex-col gap-2">
      <header className="flex h-4 min-w-0 items-center gap-1.5">
        <LogoMark className="text-ai size-3" />
        <span className="label-micro text-ai">Flint</span>
        {message.modelId && (
          <span className="text-muted-foreground truncate font-mono text-[11px]">
            · {getModelLabel(message.modelId)}
          </span>
        )}
      </header>

      {message.plan && <PlanChecklist plan={message.plan} running={running} />}

      <WorkLog activity={activity} running={running} />

      {content && <Markdown streaming={running}>{content}</Markdown>}

      {running && (
        <p className="text-shimmer w-fit text-[13px]">
          {activity.length > 0 || content ? "Working…" : "Thinking…"}
        </p>
      )}

      {message.status === "cancelled" && (
        <p className="text-muted-foreground text-[13px]">Stopped.</p>
      )}

      {message.status === "failed" && (
        <p className="text-destructive flex items-start gap-1.5 text-[13px]">
          <CircleAlertIcon
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
          />
          <span>{message.error ?? "Something went wrong."}</span>
        </p>
      )}

      {(canRetry ||
        usage ||
        (message.status === "completed" && content) ||
        (changed > 0 && onReview)) && (
        <div className="-ml-1 flex flex-wrap items-center gap-1">
          {changed > 0 && onReview && (
            <Button
              type="button"
              variant={reviewing ? "secondary" : "ghost"}
              size="xs"
              onClick={onReview}
              aria-pressed={reviewing}
            >
              <FileDiffIcon className="size-3.5" />
              <span className="tabular-nums">
                {changed} {changed === 1 ? "file" : "files"} changed
              </span>
              <span className="text-muted-foreground">· Review</span>
            </Button>
          )}
          {message.status === "completed" && content && (
            <CopyButton text={message.content} label="Copy reply" />
          )}
          {canRetry && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onRetry}
              disabled={retrying}
            >
              <RotateCcwIcon className="size-3.5" />
              Retry
            </Button>
          )}
          {usage && (
            <span
              title={describeUsage(usage)}
              className="text-muted-foreground/80 px-1 font-mono text-[11px] tabular-nums"
            >
              {formatUsage(usage)}
            </span>
          )}
        </div>
      )}
    </article>
  );
};
