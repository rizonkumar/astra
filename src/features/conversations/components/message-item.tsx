"use client";

import {
  CheckIcon,
  CopyIcon,
  MessageCircleQuestionIcon,
  PencilLineIcon,
  RotateCcwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Markdown } from "@/components/ai-elements/markdown";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { getModelLabel } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { formatClock, formatStamp, turnTiming } from "../lib/timeline";
import { describeUsage, formatUsage } from "../lib/usage";
import { useFeedbackStore } from "../store/use-feedback-store";
import type { Message } from "../types";
import { ChangedFilesCard, totalStats } from "./changed-files";
import { ContextChip, snippetLabel } from "./context-chip";
import { MessageImages } from "./message-attachments";
import { PlanChecklist } from "./plan-checklist";
import { PlanProposalCard } from "./plan-proposal-card";
import { useTimeline } from "./timeline-context";
import {
  ErrorRow,
  GutterRow,
  ReasoningRow,
  TURN_TEXT,
  TurnSummary,
  useThinkingTime,
  WorkingRow,
} from "./turn-rows";
import { WorkLog } from "./work-log";

/** A small icon action in a message footer, with a tooltip. */
const FooterAction = ({
  label,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "text-faint-foreground hover:text-foreground size-6 rounded-md pointer-coarse:size-10",
          pressed && "text-foreground bg-muted",
        )}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

const CopyAction = ({ text, label }: { text: string; label: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <FooterAction
      label={copied ? "Copied" : label}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </FooterAction>
  );
};

/** Hover meta row: shown on hover or focus, or always for the newest turn. */
const footerClass = (alwaysVisible: boolean) =>
  cn(
    "flex min-h-6 min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1 text-xs transition-opacity duration-(--duration-normal)",
    !alwaysVisible &&
      "pointer-fine:opacity-0 pointer-fine:group-hover/msg:opacity-100 pointer-fine:group-focus-within/msg:opacity-100",
  );

export const UserMessage = ({ message }: { message: Message }) => {
  const { running, onEditFrom } = useTimeline();
  const context = message.context;
  const hasContext =
    context && (context.paths.length > 0 || context.snippets.length > 0);

  return (
    <div className="group/msg relative flex min-w-0 flex-col items-end gap-1.5">
      {message.content && (
        <div className="bg-message text-foreground max-w-[85%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap">
          {message.content}
        </div>
      )}
      {message.attachments && message.attachments.length > 0 && (
        <MessageImages
          messageId={message._id}
          attachments={message.attachments}
        />
      )}
      {hasContext && (
        <ul
          aria-label="Attached context"
          className="flex max-w-[85%] flex-wrap justify-end gap-1"
        >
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
      {/* Floats in the gap to the next turn, so a hover-only row adds no space. */}
      <div
        className={cn(
          footerClass(false),
          "absolute top-full right-0 justify-end pt-0.5 pointer-coarse:static",
        )}
      >
        {message.mode === "ask" && (
          <span className="text-faint-foreground mr-1 flex items-center gap-1">
            <MessageCircleQuestionIcon aria-hidden className="size-3" />
            Ask
          </span>
        )}
        <time
          dateTime={new Date(message._creationTime).toISOString()}
          className="text-faint-foreground mr-1 tabular-nums"
        >
          {formatStamp(message._creationTime)}
        </time>
        {message.content && (
          <CopyAction text={message.content} label="Copy message" />
        )}
        {onEditFrom && (
          <FooterAction
            label={
              running ? "Stop the agent to edit from here" : "Edit from here"
            }
            disabled={running}
            onClick={() => onEditFrom(message)}
          >
            <PencilLineIcon />
          </FooterAction>
        )}
      </div>
    </div>
  );
};

/**
 * An agent turn. While it runs: reasoning, plan and the live work log, then
 * the streaming reply and a ticking "Working for 12s". Once settled the work
 * folds into one "Worked for 1m 05s · 5/5 steps · +13 −1" line, the reply
 * stays, the changed files get a card, and a quiet footer holds the actions.
 */
export const AssistantMessage = ({ message }: { message: Message }) => {
  const {
    density,
    filesByMessage,
    latestReplyId,
    retryingId,
    onRetry,
    onReview,
    running: timelineRunning,
  } = useTimeline();
  const [workOpen, setWorkOpen] = useState(false);
  const rating = useFeedbackStore((store) => store.ratings[message._id]);
  const rate = useFeedbackStore((store) => store.rate);

  const running = message.status === "processing";
  const activity = message.toolActivity ?? [];
  const plan = message.plan ?? [];
  const reasoning = message.reasoning?.trim() ?? "";
  const content = message.content.trim();
  const files = filesByMessage?.[message._id] ?? [];
  const liveFiles = files.filter((file) => file.status !== "reverted");
  const isLatest = message._id === latestReplyId;
  const { startedAt, completedAt } = turnTiming(message);
  const waiting =
    running && message.questions && !message.questions.answers ? true : false;

  const canRetry =
    isLatest &&
    !running &&
    (message.status !== "completed" || liveFiles.length === 0);
  const openFile = onReview
    ? (fileId: Parameters<NonNullable<typeof onReview>>[1]) =>
        onReview(message._id, fileId)
    : undefined;

  const thinking = running && !content && activity.length === 0;
  const thoughtFor = useThinkingTime(Boolean(reasoning) && thinking);
  const reasoningRow = reasoning && (
    <ReasoningRow text={reasoning} live={thinking} duration={thoughtFor} />
  );
  const planCard = plan.length > 0 && (
    <PlanChecklist plan={plan} running={running} />
  );
  const workLog = (
    <WorkLog
      activity={activity}
      running={running}
      files={files}
      onOpenFile={openFile}
    />
  );
  const hasWork = Boolean(reasoning) || plan.length > 0 || activity.length > 0;
  const verb =
    message.status === "cancelled"
      ? "Stopped"
      : message.status === "failed"
        ? "Failed"
        : "Worked";
  const stats = totalStats(liveFiles);

  return (
    <article
      aria-label="Flint reply"
      className="group/msg relative flex min-w-0 flex-col gap-1"
    >
      <header>
        <GutterRow icon={<LogoMark className="text-foreground" />}>
          <p className="flex h-7 items-center gap-2 pointer-coarse:h-7">
            <span className="text-[13px] font-medium">Flint</span>
            <time
              dateTime={new Date(startedAt).toISOString()}
              className="text-faint-foreground text-xs tabular-nums"
            >
              {formatClock(startedAt)}
            </time>
          </p>
        </GutterRow>
      </header>

      <div className="flex min-w-0 flex-col gap-1.5">
        {running ? (
          <>
            {reasoningRow}
            {planCard}
            {workLog}
          </>
        ) : (
          (hasWork || verb !== "Worked") && (
            <TurnSummary
              messageId={message._id}
              verb={verb}
              durationMs={completedAt ? completedAt - startedAt : null}
              steps={
                plan.length > 0
                  ? {
                      done: plan.filter((step) => step.status === "done")
                        .length,
                      total: plan.length,
                    }
                  : null
              }
              stats={liveFiles.length > 0 ? stats : null}
              hasCommands={activity.some((item) => item.commandId)}
              open={workOpen}
              onToggle={() => setWorkOpen(!workOpen)}
            >
              {hasWork && (
                <>
                  {reasoningRow}
                  {planCard}
                  {workLog}
                </>
              )}
            </TurnSummary>
          )
        )}

        {content && (
          <Markdown
            streaming={running}
            className={cn(
              TURN_TEXT,
              "pt-0.5",
              density === "roomy" && "text-[14px]",
            )}
          >
            {content}
          </Markdown>
        )}

        {message.proposal && (
          <div className={TURN_TEXT}>
            <PlanProposalCard
              message={message}
              proposal={message.proposal}
              disabled={running || timelineRunning}
            />
          </div>
        )}

        {running && (
          <WorkingRow
            startedAt={startedAt}
            label={waiting ? "Waiting for your answer" : "Working"}
          />
        )}

        {message.status === "failed" && (
          <ErrorRow
            error={message.error ?? "Something went wrong."}
            onRetry={canRetry ? () => onRetry(message._id) : undefined}
            retrying={retryingId === message._id}
          />
        )}
      </div>

      {!running && files.length > 0 && (
        <div className={TURN_TEXT}>
          <ChangedFilesCard messageId={message._id} files={files} />
        </div>
      )}

      {!running && (
        <footer
          className={cn(
            footerClass(isLatest),
            "pl-[18px]",
            // Older turns' hover rows float in the gap to the next turn.
            !isLatest &&
              "pointer-fine:absolute pointer-fine:top-full pointer-fine:right-0 pointer-fine:left-0 pointer-fine:pt-0.5",
          )}
        >
          {message.mode === "ask" && (
            <span
              className="text-faint-foreground bg-muted/60 mr-1.5 inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px]"
              title="Ask mode is read-only"
            >
              <MessageCircleQuestionIcon aria-hidden className="size-3" />
              Ask · no files changed
            </span>
          )}
          {content && <CopyAction text={message.content} label="Copy reply" />}
          {canRetry && message.status !== "failed" && (
            <FooterAction
              label="Retry"
              disabled={retryingId === message._id}
              onClick={() => onRetry(message._id)}
            >
              <RotateCcwIcon />
            </FooterAction>
          )}
          {message.status === "completed" && (
            <>
              <FooterAction
                label="Good reply"
                pressed={rating === "up"}
                onClick={() => rate(message._id, rating === "up" ? null : "up")}
              >
                <ThumbsUpIcon />
              </FooterAction>
              <FooterAction
                label="Bad reply"
                pressed={rating === "down"}
                onClick={() =>
                  rate(message._id, rating === "down" ? null : "down")
                }
              >
                <ThumbsDownIcon />
              </FooterAction>
            </>
          )}
          <span className="text-faint-foreground ml-1.5 flex min-w-0 items-center gap-1.5 tabular-nums">
            <time dateTime={new Date(completedAt ?? startedAt).toISOString()}>
              {formatStamp(completedAt ?? startedAt)}
            </time>
            {message.modelId && (
              <span className="hidden min-w-0 truncate @[22rem]/timeline:inline">
                · {getModelLabel(message.modelId)}
              </span>
            )}
            {message.usage && (
              <span
                title={describeUsage(message.usage)}
                className="hidden truncate @[30rem]/timeline:inline"
              >
                · {formatUsage(message.usage)}
              </span>
            )}
          </span>
        </footer>
      )}
    </article>
  );
};
