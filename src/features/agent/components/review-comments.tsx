"use client";

import {
  ChevronRightIcon,
  MessageSquareIcon,
  SendIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useSendToThread } from "@/features/conversations/hooks/use-send-to-thread";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { revealInScroller } from "../lib/diff-nav";
import {
  COMMENT_EDITOR_ATTRIBUTE,
  fittingComments,
  MAX_COMMENT_CHARS,
  reviewPrompt,
  type ReviewComment,
} from "../lib/review-comments";
import {
  useReviewComments,
  useThreadComments,
} from "../store/use-review-comments";

/** Writes or edits one comment under its line. ⌘Enter saves, Escape cancels. */
export const CommentEditor = ({
  initial = "",
  line,
  onSave,
  onCancel,
}: {
  initial?: string;
  line: number;
  onSave: (text: string) => void;
  onCancel: () => void;
}) => {
  const [text, setText] = useState(initial);
  const root = useRef<HTMLDivElement>(null);
  // Focus only brings the text field into view, not the buttons under it.
  useEffect(() => revealInScroller(root.current), []);
  const save = () => {
    if (text.trim()) onSave(text);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isComposingKey(event.nativeEvent)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };
  return (
    <div
      ref={root}
      className="flex flex-col gap-1.5 p-2"
      {...{ [COMMENT_EDITOR_ATTRIBUTE]: "" }}
    >
      <Textarea
        autoFocus
        value={text}
        maxLength={MAX_COMMENT_CHARS}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label={`Comment on line ${line}`}
        placeholder="What should change here?"
        className="min-h-14 w-full text-[13px]"
      />
      <span className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="xs" disabled={!text.trim()} onClick={save}>
          {initial ? "Save" : "Add comment"}
        </Button>
      </span>
    </div>
  );
};

/** A saved comment under its line: click to edit, ✕ to remove. */
export const CommentNote = ({
  comment,
  onEdit,
  onRemove,
}: {
  comment: ReviewComment;
  onEdit: () => void;
  onRemove: () => void;
}) => (
  <div className="flex items-start gap-1 py-1 pr-1 pl-3">
    <MessageSquareIcon
      aria-hidden
      className="text-muted-foreground mt-1 size-3.5 shrink-0"
    />
    <button
      type="button"
      onClick={onEdit}
      aria-label={`Edit comment on line ${comment.line}: ${comment.text}`}
      className="focus-visible:outline-ring min-w-0 flex-1 rounded-xs px-1 py-0.5 text-left text-[13px] leading-5 break-words whitespace-pre-wrap focus-visible:outline-2"
    >
      {comment.text}
    </button>
    <IconButton
      type="button"
      size="icon-xs"
      label={`Remove comment on line ${comment.line}`}
      onClick={onRemove}
    >
      <XIcon />
    </IconButton>
  </div>
);

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * The foot of a review: how many comments wait, what they are, and Send.
 * Hidden while there are none.
 */
export const ReviewCommentsBar = ({
  threadId,
  running,
}: {
  threadId: Id<"conversations"> | null;
  running: boolean;
}) => {
  const comments = useThreadComments(threadId);
  const { remove, removeAll } = useReviewComments.getState();
  const { send, sending } = useSendToThread(threadId);
  const [open, setOpen] = useState(false);

  // Comments kept from before a reload.
  useEffect(() => {
    void useReviewComments.persist.rehydrate();
  }, []);

  if (!threadId || comments.length === 0) return null;

  const submit = async () => {
    const batch = fittingComments(comments);
    if (!(await send(() => reviewPrompt(batch)))) return;
    removeAll(
      threadId,
      batch.map((comment) => comment.id),
    );
    if (batch.length < comments.length) {
      toast.info(
        `Sent the first ${batch.length} comments. Send the rest when the agent finishes.`,
      );
    }
  };

  return (
    <section
      aria-label="Your comments"
      className="bg-sidebar shrink-0 border-t"
    >
      {open && (
        <ul className="max-h-40 overflow-y-auto border-b py-1">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className="flex min-h-7 items-center gap-2 pr-1.5 pl-3 pointer-coarse:min-h-10"
            >
              <span
                title={comment.path}
                className="text-muted-foreground max-w-[45%] shrink-0 truncate font-mono text-[11.5px]"
              >
                {baseName(comment.path)}:{comment.line}
              </span>
              <span
                title={comment.text}
                className="min-w-0 flex-1 truncate text-[12.5px]"
              >
                {comment.text}
              </span>
              <IconButton
                type="button"
                size="icon-xs"
                label={`Remove comment on ${comment.path} line ${comment.line}`}
                onClick={() => remove(threadId, comment.id)}
              >
                <XIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-h-10 items-center gap-2 pr-2 pl-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-xs text-left text-[12.5px] focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-3.5 shrink-0 transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
          <span className="truncate tabular-nums">
            {plural(comments.length, "comment")}
          </span>
          {running && (
            <span className="text-faint-foreground truncate max-sm:hidden">
              · send when the agent finishes
            </span>
          )}
        </button>
        <Button
          type="button"
          size="xs"
          disabled={running || sending}
          title={running ? "Wait for the agent to finish" : undefined}
          onClick={() => void submit()}
        >
          {sending ? (
            <Spinner className="size-3.5" />
          ) : (
            <SendIcon className="size-3.5" />
          )}
          Send to agent
        </Button>
      </div>
    </section>
  );
};
