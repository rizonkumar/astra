"use client";

import {
  CheckIcon,
  CopyIcon,
  GitForkIcon,
  MessageCircleQuestionIcon,
  PencilLineIcon,
  RotateCcwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Undo2Icon,
} from "lucide-react";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Markdown } from "@/components/ai-elements/markdown";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { getModelLabel, NO_TOOLS_MESSAGE } from "@/lib/ai/model-ref";
import { PullCommentsCard } from "@/features/pull-review/components/pull-comments-card";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { cn } from "@/lib/utils";

import { useLiveReply } from "../hooks/use-live-reply";
import { modelName } from "../lib/backup-model";
import { describeFailureKind } from "../lib/failure-kind";
import { FIND_REGION } from "../lib/find-dom";
import { savedReplyText } from "../lib/reply-text";
import { smallModelNotice } from "../lib/run-profile";
import {
  formatClock,
  formatStamp,
  shownDuration,
  turnTiming,
} from "../lib/timeline";
import { describeRunUsage, formatUsage, totalUsage } from "../lib/usage";
import { useComposerStore } from "../store/use-composer-store";
import { useFeedbackStore } from "../store/use-feedback-store";
import type { Message } from "../types";
import { BranchRunCard } from "./branch-run-card";
import { ChangedFilesCard, totalStats } from "./changed-files";
import { baseName, clashDirs } from "../lib/context-files";
import { ContextChip, snippetLabel, useContextFileInfo } from "./context-chip";
import { HelperRows } from "./helper-rows";
import { MessageAttachments } from "./message-attachments";
import { PlanChecklist } from "./plan-checklist";
import { PlanProposalCard } from "./plan-proposal-card";
import { RuleOfferCard } from "./rule-offer-card";
import { PromptEditor } from "./prompt-editor";
import { ReplyCodeProvider } from "./reply-code-provider";
import { useTimeline } from "./timeline-context";
import {
  ErrorRow,
  ModelName,
  ModelSwitchRow,
  NoticeRow,
  GutterRow,
  ReasoningRow,
  TURN_TEXT,
  TurnSummary,
  useThinkingTime,
  WorkingRow,
} from "./turn-rows";
import { WorkLog } from "./work-log";

const NO_PATHS: string[] = [];
/** How long a copy button shows "Copied". */
const COPIED_FLASH_MS = 1500;

/** A small icon action in a message footer, with a tooltip. */
const FooterAction = ({
  label,
  onClick,
  pressed,
  disabled,
  children,
  ...data
}: {
  "data-edit-prompt"?: string;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        {...data}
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
  const resetTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(resetTimer.current), []);
  return (
    <FooterAction
      label={copied ? "Copied" : label}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.clearTimeout(resetTimer.current);
          resetTimer.current = window.setTimeout(
            () => setCopied(false),
            COPIED_FLASH_MS,
          );
        })
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </FooterAction>
  );
};

/** Goes on in a new thread that has everything up to this message. */
const ForkAction = ({ message }: { message: Message }) => {
  const { onFork, forkingId } = useTimeline();
  if (!onFork) return null;
  return (
    <FooterAction
      label="Fork into a new thread"
      disabled={Boolean(forkingId)}
      onClick={() => onFork(message)}
    >
      {forkingId === message._id ? <Spinner /> : <GitForkIcon />}
    </FooterAction>
  );
};

/** How a failed reply's error card reads, by why it failed. */
const describeFailure = (message: Message) => {
  const error = message.error ?? "Something went wrong.";
  // Replies that failed before error codes existed still get the actions.
  const code =
    message.errorCode ?? (error === NO_TOOLS_MESSAGE ? "no_tools" : undefined);
  switch (code) {
    case "interrupted":
      return {
        title: "Interrupted",
        error,
        tone: "neutral" as const,
        switchable: false,
      };
    case "budget":
      return {
        title: "Monthly budget reached",
        error,
        tone: "neutral" as const,
        switchable: false,
        pickModel: true,
        pickModelLabel: "Use a local model",
        settings: "usage" as const,
        settingsLabel: "Change budget",
      };
    case "tool_call":
      return {
        title: error,
        error:
          "Small models often get tool calls wrong. Retry, pick a model that handles tools well, or ask in read-only Ask mode.",
        tone: "error" as const,
        switchable: true,
      };
    case "no_tools":
      return { error, tone: "error" as const, switchable: true };
    default: {
      const hint = describeFailureKind(error);
      return {
        title: hint.title,
        error,
        tone: "error" as const,
        switchable: false,
        pickModel: hint.switchModel,
        settings: hint.settings,
      };
    }
  }
};

/** The first word of a settled turn's summary line. */
const turnVerb = (message: Message) => {
  if (message.status === "cancelled") return "Stopped";
  if (message.errorCode === "interrupted") return "Interrupted";
  if (message.errorCode === "budget") return "Stopped";
  return message.status === "failed" ? "Failed" : "Worked";
};

/** Follows the model's name while a run waits for it. */
const NOT_ANSWERING = "isn't answering, trying again";

/**
 * Whether a turn without any work to unfold still gets its summary line: how
 * long a failed one took, or that it was stopped, which nothing else says.
 */
const saysEnough = (message: Message, durationMs: number | null) =>
  message.status === "cancelled" ||
  (message.status === "failed" && durationMs !== null);

/** Hover meta row: shown on hover or focus, or always for the newest turn. */
const footerClass = (alwaysVisible: boolean) =>
  cn(
    "flex min-h-6 min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1 text-xs transition-opacity duration-(--duration-normal)",
    !alwaysVisible &&
      "pointer-fine:opacity-0 pointer-fine:group-hover/msg:opacity-100 pointer-fine:group-focus-within/msg:opacity-100",
  );

const UserMessageView = ({ message }: { message: Message }) => {
  const { running, onEdit, editingId, onGoBackTo, authorOf } = useTimeline();
  const author = authorOf(message);
  const sentAt = message.sentAt ?? message._creationTime;
  const context = message.context;
  const hasContext =
    context && (context.paths.length > 0 || context.snippets.length > 0);
  const contextInfo = useContextFileInfo(
    message.projectId,
    context?.paths ?? NO_PATHS,
  );
  const contextPaths = context?.paths;
  const contextDirs = useMemo(
    () => clashDirs(contextPaths ?? NO_PATHS),
    [contextPaths],
  );

  if (editingId === message._id) return <PromptEditor message={message} />;

  return (
    <div className="group/msg relative flex min-w-0 flex-col items-end gap-1.5">
      {author && (
        <span className="text-muted-foreground -mb-0.5 max-w-[85%] truncate px-1 text-xs">
          {author}
        </span>
      )}
      {message.content && (
        <div
          {...{ [FIND_REGION]: "" }}
          className="bg-message text-foreground max-w-[85%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap"
        >
          {message.content}
        </div>
      )}
      {message.attachments && message.attachments.length > 0 && (
        <MessageAttachments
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
            <li key={path} className="min-w-0">
              <ContextChip
                kind="file"
                path={path}
                label={baseName(path)}
                dir={contextDirs.get(path)}
                info={contextInfo.get(path)}
              />
            </li>
          ))}
          {context?.snippets.map((snippet, index) => (
            <li key={index} className="min-w-0">
              <ContextChip
                kind="snippet"
                path={snippet.path}
                label={snippetLabel(snippet)}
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
          dateTime={new Date(sentAt).toISOString()}
          className="text-faint-foreground mr-1 tabular-nums"
        >
          {formatStamp(sentAt)}
        </time>
        {message.content && (
          <CopyAction text={message.content} label="Copy message" />
        )}
        {onEdit && !author && (
          <FooterAction
            label="Edit and send in a new thread"
            data-edit-prompt={message._id}
            onClick={() => onEdit(message)}
          >
            <PencilLineIcon />
          </FooterAction>
        )}
        {onGoBackTo && (
          <FooterAction
            label={
              running ? "Stop the agent to go back to here" : "Go back to here"
            }
            disabled={running}
            onClick={() => onGoBackTo(message)}
          >
            <Undo2Icon />
          </FooterAction>
        )}
        <ForkAction message={message} />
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
const AssistantMessageView = ({ message: saved }: { message: Message }) => {
  const { message, retrying } = useLiveReply(saved);
  const {
    density,
    filesByMessage,
    branchRuns,
    pullReview,
    latestReplyId,
    retryingId,
    onRetry,
    onReview,
    running: timelineRunning,
    canEdit,
    authorOf,
  } = useTimeline();
  const [workOpen, setWorkOpen] = useState(false);
  const rating = useFeedbackStore((store) => store.ratings[message._id]);
  const setMode = useComposerStore((store) => store.setMode);
  const setModelPickerOpen = useComposerStore(
    (store) => store.setModelPickerOpen,
  );
  const rate = useFeedbackStore((store) => store.rate);

  const running = message.status === "processing";
  const activity = message.toolActivity ?? [];
  const helpers = message.helpers ?? [];
  const helping =
    running && helpers.some((helper) => helper.status === "running");
  const plan = message.plan ?? [];
  const reasoning = message.reasoning?.trim() ?? "";
  // Also cleans replies saved before the agent kept raw tool calls out.
  const { modelSwitch } = message;
  const switched = modelSwitch !== undefined;
  const content = useMemo(
    () =>
      savedReplyText(
        { content: message.content, modelId: message.modelId, switched },
        running,
      ),
    [message.content, message.modelId, switched, running],
  );
  const usage = totalUsage(message);
  const files = filesByMessage?.[message._id] ?? [];
  const pullComments = pullReview?.byMessage[message._id] ?? [];
  const branchFiles = branchRuns?.byRun[message._id] ?? [];
  const liveFiles = files.filter((file) => file.status !== "reverted");
  const isLatest = message._id === latestReplyId;
  const { startedAt, completedAt } = turnTiming(message);
  const waiting = Boolean(
    running && message.questions && !message.questions.answers,
  );

  let workingLabel = "Working";
  if (waiting) {
    const whose = authorOf(message);
    const what = message.questions?.approval ? "approval" : "answer";
    workingLabel = whose
      ? `Waiting for ${what} from ${whose}`
      : `Waiting for your ${what}`;
  }

  const notAnswering = retrying && !waiting ? retrying : null;

  const canRetry =
    canEdit &&
    isLatest &&
    !running &&
    (message.status !== "completed" || liveFiles.length === 0);
  const openFile = onReview
    ? (fileId: Parameters<NonNullable<typeof onReview>>[1]) =>
        onReview(message._id, fileId)
    : undefined;

  const thinking =
    running && !content && activity.length === 0 && helpers.length === 0;
  const thoughtFor = useThinkingTime(Boolean(reasoning) && thinking);
  const reasoningRow = reasoning && (
    <ReasoningRow text={reasoning} live={thinking} duration={thoughtFor} />
  );
  const planCard = plan.length > 0 && (
    <PlanChecklist plan={plan} running={running} />
  );
  const workLog = (
    <>
      <WorkLog
        // What helpers did is under their own rows.
        activity={
          helpers.length > 0
            ? activity.filter((item) => item.helperId === undefined)
            : activity
        }
        running={running && !helping}
        files={files}
        onOpenFile={openFile}
      />
      <HelperRows
        helpers={helpers}
        activity={activity}
        running={running}
        endedAt={message.completedAt}
        files={files}
        onOpenFile={openFile}
      />
    </>
  );
  const hasWork =
    Boolean(reasoning) ||
    plan.length > 0 ||
    activity.length > 0 ||
    helpers.length > 0;
  const failure = message.status === "failed" ? describeFailure(message) : null;
  const verb = turnVerb(message);
  const durationMs = shownDuration(startedAt, completedAt);
  const stats = totalStats(liveFiles);

  return (
    <article
      aria-label="Flint reply"
      className="group/msg relative flex min-w-0 flex-col gap-1"
    >
      <header>
        <GutterRow compact icon={<LogoMark className="text-foreground" />}>
          <p className="flex h-7 items-center gap-2">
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
          (hasWork || saysEnough(message, durationMs)) && (
            <TurnSummary
              messageId={message._id}
              verb={verb}
              durationMs={durationMs}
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
              hasCommands={activity.some((item) => item.tool === "runCommand")}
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

        {modelSwitch && <ModelSwitchRow modelSwitch={modelSwitch} />}

        {content && (
          <ReplyCodeProvider message={message}>
            <div {...{ [FIND_REGION]: "" }} className="min-w-0">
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
            </div>
          </ReplyCodeProvider>
        )}

        {message.proposal && (
          <div {...{ [FIND_REGION]: "" }} className={TURN_TEXT}>
            <PlanProposalCard
              message={message}
              proposal={message.proposal}
              disabled={running || timelineRunning}
            />
          </div>
        )}

        {message.ruleOffer && !running && (
          <div className={TURN_TEXT}>
            <RuleOfferCard message={message} offer={message.ruleOffer} />
          </div>
        )}

        {running && (
          <WorkingRow
            startedAt={notAnswering ? notAnswering.since : startedAt}
            label={
              notAnswering ? (
                <>
                  <ModelName modelRef={notAnswering.modelId} /> {NOT_ANSWERING}
                </>
              ) : (
                workingLabel
              )
            }
          />
        )}
        {running && (
          // The row's timer ticks, so it isn't read out itself.
          <p role="status" className="sr-only">
            {notAnswering &&
              `${modelName(notAnswering.modelId)} ${NOT_ANSWERING}`}
          </p>
        )}

        {failure && (
          <ErrorRow
            title={failure.title}
            error={failure.error}
            tone={failure.tone}
            onRetry={canRetry ? () => onRetry(message._id) : undefined}
            retrying={retryingId === message._id}
            settingsLabel={failure.settingsLabel}
            pickModelLabel={failure.pickModelLabel}
            onPickModel={
              canRetry && (failure.switchable || failure.pickModel)
                ? () => setModelPickerOpen(true)
                : undefined
            }
            onOpenSettings={
              failure.settings
                ? () => openSettings(failure.settings)
                : undefined
            }
            onAskMode={
              canRetry && failure.switchable && message.mode !== "ask"
                ? () => {
                    setMode("ask");
                    onRetry(message._id, "ask");
                  }
                : undefined
            }
          />
        )}

        {!running && message.notice === "small_model" && message.modelId && (
          <NoticeRow
            text={smallModelNotice(
              getModelLabel(message.modelId).replace(/:latest$/, ""),
            )}
            onPickModel={canRetry ? () => setModelPickerOpen(true) : undefined}
          />
        )}
      </div>

      {pullReview && pullComments.length > 0 && (
        <div className={cn(TURN_TEXT, "pt-1")}>
          <PullCommentsCard
            review={pullReview.review}
            conversationId={message.conversationId}
            comments={pullComments}
            running={running}
            canEdit={canEdit}
          />
        </div>
      )}

      {!running && files.length > 0 && (
        <div className={cn(TURN_TEXT, "pt-1")}>
          <ChangedFilesCard messageId={message._id} files={files} />
        </div>
      )}

      {!running && branchFiles.length > 0 && branchRuns && (
        <div className={cn(TURN_TEXT, "pt-1")}>
          <BranchRunCard
            messageId={message._id}
            branchName={branchRuns.branch.name}
            files={branchFiles}
          />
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
              title={
                files.length > 0
                  ? "Ask mode is read-only; these changes came from applying its code blocks"
                  : "Ask mode is read-only"
              }
            >
              <MessageCircleQuestionIcon aria-hidden className="size-3" />
              {files.length > 0 ? "Ask" : "Ask · no files changed"}
            </span>
          )}
          {content && <CopyAction text={content} label="Copy reply" />}
          {canRetry && message.status !== "failed" && (
            <FooterAction
              label="Retry"
              disabled={retryingId === message._id}
              onClick={() => onRetry(message._id)}
            >
              <RotateCcwIcon />
            </FooterAction>
          )}
          <ForkAction message={message} />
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
            {usage && (
              <span
                title={describeRunUsage(message)}
                className="hidden truncate @[30rem]/timeline:inline"
              >
                · {formatUsage(usage)}
              </span>
            )}
          </span>
        </footer>
      )}
    </article>
  );
};

// Re-render a turn only when its own message changes, not on every streamed
// update to another one.
export const UserMessage = memo(UserMessageView);
export const AssistantMessage = memo(AssistantMessageView);
