"use client";

import { CircleAlertIcon, RotateCcwIcon } from "lucide-react";

import { CopyButton, Markdown } from "@/components/ai-elements/markdown";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getModelLabel } from "@/lib/ai/model-ref";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { ToolActivity } from "./tool-activity";

type Message = Doc<"messages">;

export const UserMessage = ({ message }: { message: Message }) => (
  <div className="border-border bg-card text-foreground rounded-sm border px-3 py-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap">
    {message.content}
  </div>
);

interface AssistantMessageProps {
  message: Message;
  /** Retry is offered only on the latest reply so history stays coherent. */
  onRetry?: () => void;
  retrying?: boolean;
}

/** An agent reply, marked with the tide AI accent. */
export const AssistantMessage = ({
  message,
  onRetry,
  retrying,
}: AssistantMessageProps) => {
  const running = message.status === "processing";
  const activity = message.toolActivity ?? [];
  const content = message.content.trim();
  const canRetry =
    onRetry && (message.status === "failed" || message.status === "cancelled");

  return (
    <article aria-label="Vela reply" className="flex min-w-0 flex-col gap-2">
      <header className="flex h-4 min-w-0 items-center gap-1.5">
        <LogoMark className="text-ai size-3" />
        <span className="label-micro text-ai">Vela</span>
        {message.modelId && (
          <span className="text-muted-foreground truncate font-mono text-[11px]">
            · {getModelLabel(message.modelId)}
          </span>
        )}
      </header>

      <ToolActivity activity={activity} running={running} />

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

      {(canRetry || (message.status === "completed" && content)) && (
        <div className="-ml-1 flex items-center gap-1">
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
        </div>
      )}
    </article>
  );
};
