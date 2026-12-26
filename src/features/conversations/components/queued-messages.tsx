"use client";

import { ClockIcon, PencilIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SettingsLink } from "@/features/settings/components/settings-link";

import type { Id } from "../../../../convex/_generated/dataModel";
import { QUEUE_HOLD_MS } from "../../../../convex/lib/queue";
import type { EditResult, QueuedMessage } from "../hooks/use-message-queue";
import {
  heldBack,
  leftQueue,
  unsavedText,
  type QueueEdit,
} from "../lib/queue-state";

type Change = (id: Id<"queuedMessages">) => void;

interface QueueActions {
  onEdit: (id: Id<"queuedMessages">, content: string) => Promise<EditResult>;
  onHold: (id: Id<"queuedMessages">, held: boolean) => void;
  onRemove: Change;
  onRetry: Change;
}

/** Which message a button is about, short enough to listen to. */
const nameOf = (item: QueuedMessage) => {
  const text = item.content.replace(/\s+/g, " ").trim();
  if (!text) return plural(item.attachments, "file");
  return text.length > 60 ? `${text.slice(0, 60).trimEnd()}…` : text;
};

const WAITING = {
  failed: "Waits for the failed message above",
  edit: "Waits while you edit the one above",
};

/** Editing one message in place; it isn't sent meanwhile. */
const QueuedEditor = ({
  item,
  value,
  saving,
  onChange,
  onSave,
  onClose,
  onHold,
}: {
  item: QueuedMessage;
  value: string;
  saving: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
  onHold: QueueActions["onHold"];
}) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const holdRef = useRef(onHold);
  const savingRef = useRef(saving);
  useEffect(() => {
    holdRef.current = onHold;
    savingRef.current = saving;
  });

  const id = item._id;
  useEffect(() => {
    // The server lets a hold lapse, in case the tab closes: keep renewing it.
    // Not while saving, which ends the hold.
    const renew = () => {
      if (!savingRef.current) holdRef.current(id, true);
    };
    renew();
    const timer = window.setInterval(renew, QUEUE_HOLD_MS / 5);
    // Timers don't run while the computer sleeps.
    document.addEventListener("visibilitychange", renew);
    ref.current?.focus();
    ref.current?.setSelectionRange(
      ref.current.value.length,
      ref.current.value.length,
    );
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", renew);
      // Saving releases it by itself.
      if (!savingRef.current) holdRef.current(id, false);
    };
  }, [id]);

  const canSave = !saving && (value.trim().length > 0 || item.attachments > 0);

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1.5 py-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave();
      }}
    >
      <Textarea
        ref={ref}
        value={value}
        rows={1}
        maxLength={20_000}
        aria-label="Edit queued message"
        readOnly={saving}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!saving) onClose();
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (canSave) onSave();
          }
        }}
        className="max-h-32 min-h-9 resize-none text-[13px]"
      />
      <div className="flex justify-end gap-1">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={saving}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button type="submit" variant="secondary" size="xs" disabled={!canSave}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
};

/** Messages waiting for the running reply to finish, above the composer. */
export const QueuedMessages = ({
  queue,
  running,
  onEdit,
  onHold,
  onRemove,
  onRetry,
  onRescue,
}: QueueActions & {
  queue: QueuedMessage[];
  running: boolean;
  /** Takes back an edit whose message was sent or removed meanwhile. */
  onRescue: (text: string) => void;
}) => {
  const [editing, setEditing] = useState<QueueEdit | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const rescue = (edit: QueueEdit) => {
    const text = unsavedText(edit);
    if (text === null) return;
    onRescue(text);
    toast("That message left the queue before your edit was saved", {
      description: "Your edit is in the message box.",
    });
  };

  const gone = editing !== null && leftQueue(editing, queue);
  const settleRef = useRef(() => {});
  useEffect(() => {
    settleRef.current = () => {
      if (!editing) return;
      rescue(editing);
      setEditing(null);
    };
  });
  useEffect(() => {
    if (gone) settleRef.current();
  }, [gone]);

  if (queue.length === 0) return null;
  const waiting = heldBack(queue, editing?.id ?? null);

  const close = (id: string) => {
    setEditing((current) => (current?.id === id ? null : current));
    // Back to where editing started, once the button is there again.
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-edit="${id}"]`)
        ?.focus(),
    );
  };

  const save = async (edit: QueueEdit, id: Id<"queuedMessages">) => {
    setEditing({ ...edit, saving: true });
    const result = await onEdit(id, edit.value.trim());
    if (result === "failed") {
      setEditing((current) =>
        current?.id === id ? { ...current, saving: false } : current,
      );
      return;
    }
    if (result === "gone") rescue(edit);
    close(id);
  };

  return (
    <ul
      ref={listRef}
      aria-label="Queued messages"
      className="@container flex max-h-48 flex-col gap-1 overflow-y-auto p-1"
    >
      {queue.map((item) => (
        <li
          key={item._id}
          className={cn(
            "bg-muted/50 flex min-h-8 min-w-0 shrink-0 items-center gap-2 rounded-lg pr-1 pl-2.5 text-[13px]",
            // Beside its buttons there is no room to read why it failed.
            item.failed && "@max-md:flex-wrap @max-md:gap-y-0 @max-md:pb-1",
          )}
        >
          {editing?.id === item._id ? (
            <QueuedEditor
              item={item}
              value={editing.value}
              saving={editing.saving}
              onChange={(value) => setEditing({ ...editing, value })}
              onSave={() => void save(editing, item._id)}
              onHold={onHold}
              onClose={() => close(item._id)}
            />
          ) : (
            <>
              <ClockIcon
                aria-hidden
                className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
              />
              <span
                className={cn(
                  "flex min-w-0 flex-1 flex-col py-1",
                  item.failed && "@max-md:basis-[calc(100%-2rem)]",
                )}
              >
                <span
                  className="text-muted-foreground truncate"
                  title={item.content || undefined}
                >
                  {item.content || plural(item.attachments, "file")}
                </span>
                {item.failed && (
                  <span
                    role="status"
                    className="text-destructive line-clamp-2 text-[11px]"
                  >
                    Couldn&apos;t send. {item.error}
                  </span>
                )}
                {waiting.has(item._id) && (
                  <span className="text-faint-foreground text-[11px]">
                    {item.content && item.attachments > 0
                      ? `${plural(item.attachments, "file")} · `
                      : ""}
                    {WAITING[waiting.get(item._id)!]}
                  </span>
                )}
              </span>
              {!item.failed && !waiting.has(item._id) && (
                <span className="text-faint-foreground shrink-0 text-[11px] @max-md:hidden">
                  {item.content && item.attachments > 0
                    ? `${plural(item.attachments, "file")} · `
                    : ""}
                  {running ? "Sends when Flint finishes" : "Sending soon"}
                </span>
              )}
              {item.failed && (
                <SettingsLink
                  message={item.error}
                  className="h-6 self-center @max-md:ml-5.5"
                />
              )}
              {item.failed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="@max-md:mr-auto pointer-coarse:h-10"
                  onClick={() => onRetry(item._id)}
                >
                  Retry
                </Button>
              )}
              <IconButton
                type="button"
                size="icon-xs"
                data-edit={item._id}
                aria-label={`Edit queued message: ${nameOf(item)}`}
                label="Edit"
                className="pointer-coarse:size-8"
                disabled={editing?.saving}
                onClick={() =>
                  setEditing({
                    id: item._id,
                    original: item.content,
                    value: item.content,
                    saving: false,
                  })
                }
              >
                <PencilIcon />
              </IconButton>
              <IconButton
                type="button"
                size="icon-xs"
                aria-label={`Remove queued message: ${nameOf(item)}`}
                label="Remove"
                className="pointer-coarse:size-8"
                onClick={() => onRemove(item._id)}
              >
                <XIcon />
              </IconButton>
            </>
          )}
        </li>
      ))}
    </ul>
  );
};
