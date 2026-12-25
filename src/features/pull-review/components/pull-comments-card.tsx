"use client";

import { useMutation } from "convex/react";
import {
  CheckIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  PencilLineIcon,
  SendIcon,
  XIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Markdown } from "@/components/ai-elements/markdown";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { LineText } from "@/features/agent/components/line-text";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { errorMessage, postGit } from "@/features/source-control/lib/client";
import { lineChanges } from "@/lib/diff-words";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { MAX_PULL_COMMENT_CHARS } from "../../../../convex/lib/pullReviews";

type Comment = Doc<"pullComments">;

const LINE_CLASS = {
  add: "bg-diff-add/10",
  del: "bg-diff-del/10",
  context: "",
} as const;
const SIGN = { add: "+", del: "−", context: " " } as const;

const Snippet = ({ lines }: { lines: Comment["snippet"] }) => {
  const { marks } = useMemo(() => lineChanges(lines), [lines]);
  return (
    <pre
      tabIndex={0}
      aria-label="Code"
      className="focus-visible:outline-ring bg-muted/30 overflow-x-auto rounded-md border py-1 font-mono text-[11.5px] leading-4.5 focus-visible:outline-2"
    >
      <code className="block w-max min-w-full">
        {lines.map((line, index) => (
          <span
            key={index}
            className={cn("block pr-3 whitespace-pre", LINE_CLASS[line.type])}
          >
            <span className="text-faint-foreground inline-block w-9 pr-2 text-right tabular-nums select-none">
              {line.line}
            </span>
            <span aria-hidden className="text-faint-foreground pr-1.5">
              {SIGN[line.type]}
            </span>
            <LineText
              text={line.text}
              type={line.type}
              marks={marks.get(line)}
            />
          </span>
        ))}
      </code>
    </pre>
  );
};

const CommentForm = ({
  comment,
  onDone,
}: {
  comment: Comment;
  onDone: () => void;
}) => {
  const edit = useMutation(api.pullReviews.edit);
  const [body, setBody] = useState(comment.body);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!body.trim() || saving) return;
    setSaving(true);
    try {
      await edit({ id: comment._id, body });
      onDone();
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't save the comment."));
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        autoFocus
        value={body}
        maxLength={MAX_PULL_COMMENT_CHARS}
        aria-label={`Comment on ${comment.path} line ${comment.line}`}
        className="min-h-16 text-[13px]"
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          // Escape would also drop the comment.
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onDone();
          } else if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void save();
          }
        }}
      />
      <span className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="xs" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={!body.trim() || saving}
          onClick={() => void save()}
        >
          Save
        </Button>
      </span>
    </div>
  );
};

const CommentRow = ({
  comment,
  picked,
  onPick,
  canEdit,
  posting,
}: {
  comment: Comment;
  picked: boolean;
  onPick: () => void;
  canEdit: boolean;
  posting: boolean;
}) => {
  const remove = useMutation(api.pullReviews.remove);
  const [editing, setEditing] = useState(false);
  const posted = comment.postedAt !== undefined;
  const place = `${comment.path}:${comment.line}`;
  const open = canEdit && !posted;

  return (
    <li className="border-border/70 flex flex-col gap-1.5 border-t px-3 py-2.5 first:border-t-0">
      <div className="flex min-h-6 min-w-0 items-center gap-2">
        <label
          title={place}
          className="text-muted-foreground flex min-w-0 flex-1 items-center gap-2 font-mono text-xs pointer-coarse:min-h-10"
        >
          {open && (
            <Checkbox
              checked={picked}
              disabled={posting}
              onCheckedChange={onPick}
              aria-label={`Post the comment on ${place}`}
            />
          )}
          <span className="truncate">{place}</span>
        </label>
        {posted && (
          <a
            href={comment.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex shrink-0 items-center gap-1 rounded-sm text-xs focus-visible:outline-2"
          >
            <CheckIcon aria-hidden className="text-success size-3.5" />
            Posted
            <ExternalLinkIcon
              aria-label="on GitHub (new tab)"
              className="size-3"
            />
          </a>
        )}
        {open && !editing && (
          <span className="flex shrink-0 items-center">
            <IconButton
              type="button"
              size="icon-xs"
              className="pointer-coarse:size-10"
              label={`Edit the comment on ${place}`}
              disabled={posting}
              onClick={() => setEditing(true)}
            >
              <PencilLineIcon />
            </IconButton>
            <IconButton
              type="button"
              size="icon-xs"
              className="pointer-coarse:size-10"
              label={`Remove the comment on ${place}`}
              disabled={posting}
              onClick={() =>
                void remove({ id: comment._id }).catch((error: unknown) =>
                  toast.error(
                    getMutationErrorMessage(
                      error,
                      "Couldn't remove the comment.",
                    ),
                  ),
                )
              }
            >
              <XIcon />
            </IconButton>
          </span>
        )}
      </div>
      <Snippet lines={comment.snippet} />
      {editing && open ? (
        <CommentForm comment={comment} onDone={() => setEditing(false)} />
      ) : (
        <Markdown className={cn(open && !picked && "text-muted-foreground")}>
          {comment.body}
        </Markdown>
      )}
    </li>
  );
};

/**
 * Under a reply that reviewed a pull request: the comments it drafted, to
 * edit, drop or post to GitHub. Nothing is posted until the user says so.
 */
export const PullCommentsCard = ({
  review,
  conversationId,
  comments,
  running,
  canEdit,
}: {
  review: { number: number; url: string };
  conversationId: Id<"conversations">;
  comments: Comment[];
  /** The agent may still add comments. */
  running: boolean;
  canEdit: boolean;
}) => {
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [posting, setPosting] = useState(false);
  const drafts = comments.filter((comment) => comment.postedAt === undefined);
  const picked = drafts.filter((comment) => !dropped.has(comment._id));

  const toggle = (id: string) =>
    setDropped((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const post = async () => {
    setPosting(true);
    try {
      const { posted } = await postGit<{ posted: number }>("pulls/comments", {
        conversationId,
        ids: picked.map((comment) => comment._id),
      });
      toast.success(`Posted ${plural(posted, "comment")} to #${review.number}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPosting(false);
    }
  };

  return (
    <section
      aria-label="Review comments"
      className="border-border bg-card/40 overflow-clip rounded-xl border"
    >
      {/* Stays in view: with many comments, Post is a long way up. */}
      <header className="bg-background sticky top-0 z-10 flex min-h-12 items-center gap-2 border-b py-2 pr-2 pl-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium">
            {plural(comments.length, "comment")}
          </span>
          <a
            href={review.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-faint-foreground hover:text-foreground focus-visible:outline-ring flex w-fit max-w-full min-w-0 items-center gap-1 rounded-sm text-[11.5px] focus-visible:outline-2"
          >
            <MessageSquareIcon aria-hidden className="size-3 shrink-0" />
            <span className="truncate">
              {drafts.length > 0
                ? `Drafts for #${review.number}, not posted yet`
                : `On #${review.number}`}
            </span>
          </a>
        </div>
        {canEdit && drafts.length > 0 && (
          <Button
            type="button"
            size="xs"
            className="shrink-0 pointer-coarse:h-10"
            disabled={picked.length === 0 || posting || running}
            title={running ? "Wait for the agent to finish" : undefined}
            onClick={() => void post()}
          >
            {posting ? (
              <Spinner className="size-3.5" />
            ) : (
              <SendIcon className="size-3.5" />
            )}
            {picked.length > 0
              ? `Post ${plural(picked.length, "comment")}`
              : "Post"}
          </Button>
        )}
      </header>
      <ul>
        {comments.map((comment) => (
          <CommentRow
            key={comment._id}
            comment={comment}
            picked={!dropped.has(comment._id)}
            onPick={() => toggle(comment._id)}
            canEdit={canEdit}
            posting={posting}
          />
        ))}
      </ul>
    </section>
  );
};
