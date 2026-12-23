"use client";

import { ClockIcon, PencilIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { QueuedMessage } from "../hooks/use-message-queue";

type Change = (id: Id<"queuedMessages">) => void;

interface QueueActions {
  onEdit: (id: Id<"queuedMessages">, content: string) => Promise<boolean>;
  onHold: (id: Id<"queuedMessages">, held: boolean) => void;
  onRemove: Change;
  onRetry: Change;
}

const filesLabel = (count: number) => `${count} file${count === 1 ? "" : "s"}`;

/** Editing one message in place; it isn't sent meanwhile. */
const QueuedEditor = ({
  item,
  onSave,
  onClose,
  onHold,
}: {
  item: QueuedMessage;
  onSave: QueueActions["onEdit"];
  onClose: () => void;
  onHold: QueueActions["onHold"];
}) => {
  const [value, setValue] = useState(item.content);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const saved = useRef(false);
  const holdRef = useRef(onHold);
  useEffect(() => {
    holdRef.current = onHold;
  });

  const id = item._id;
  useEffect(() => {
    holdRef.current(id, true);
    ref.current?.focus();
    ref.current?.setSelectionRange(
      ref.current.value.length,
      ref.current.value.length,
    );
    return () => {
      // Saving releases it by itself.
      if (!saved.current) holdRef.current(id, false);
    };
  }, [id]);

  const canSave = !saving && (value.trim().length > 0 || item.attachments > 0);
  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    saved.current = await onSave(id, value.trim());
    setSaving(false);
    if (saved.current) onClose();
  };

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1.5 py-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Textarea
        ref={ref}
        value={value}
        rows={1}
        maxLength={20_000}
        aria-label="Edit queued message"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void save();
          }
        }}
        className="max-h-32 min-h-9 resize-none text-[13px]"
      />
      <div className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="xs" onClick={onClose}>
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
}: QueueActions & {
  queue: QueuedMessage[];
  running: boolean;
}) => {
  const [editing, setEditing] = useState<Id<"queuedMessages"> | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  if (queue.length === 0) return null;

  const close = (id: string) => {
    setEditing(null);
    // Back to where editing started, once the button is there again.
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-edit="${id}"]`)
        ?.focus(),
    );
  };

  return (
    <ul
      ref={listRef}
      aria-label="Queued messages"
      className="flex max-h-48 flex-col gap-1 overflow-y-auto px-1"
    >
      {queue.map((item) => (
        <li
          key={item._id}
          className="bg-muted/50 flex min-h-8 min-w-0 shrink-0 items-center gap-2 rounded-lg pr-1 pl-2.5 text-[13px]"
        >
          {editing === item._id ? (
            <QueuedEditor
              item={item}
              onSave={onEdit}
              onHold={onHold}
              onClose={() => close(item._id)}
            />
          ) : (
            <>
              <ClockIcon
                aria-hidden
                className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
              />
              <span className="flex min-w-0 flex-1 flex-col py-1">
                <span
                  className="text-muted-foreground truncate"
                  title={item.content || undefined}
                >
                  {item.content || filesLabel(item.attachments)}
                </span>
                {item.failed && (
                  <span
                    role="status"
                    className="text-destructive line-clamp-2 text-[11px]"
                  >
                    Couldn&apos;t send. {item.error}
                  </span>
                )}
              </span>
              {!item.failed && (
                <span className="text-faint-foreground shrink-0 text-[11px] max-sm:hidden">
                  {item.content && item.attachments > 0
                    ? `${filesLabel(item.attachments)} · `
                    : ""}
                  {running ? "Sends when Flint finishes" : "Sending soon"}
                </span>
              )}
              {item.failed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onRetry(item._id)}
                >
                  Retry
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-edit={item._id}
                aria-label="Edit queued message"
                title="Edit"
                className="pointer-coarse:size-8"
                onClick={() => setEditing(item._id)}
              >
                <PencilIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Remove queued message"
                title="Remove"
                className="pointer-coarse:size-8"
                onClick={() => onRemove(item._id)}
              >
                <XIcon />
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
};
