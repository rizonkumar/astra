"use client";

import { useMutation } from "convex/react";
import { formatDistanceToNowStrict } from "date-fns";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { FaDiscord, FaSlack } from "react-icons/fa6";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  ScopeField,
  Segmented,
} from "@/features/mcp/components/mcp-server-form";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { PublicChatWebhook } from "../../../../convex/chatWebhooks";
import type { Doc } from "../../../../convex/_generated/dataModel";
import {
  CHAT_SERVICE_NAMES,
  type ChatService,
} from "../../../../convex/lib/chatWebhooks";
import type { NoticeStatus } from "../../../../convex/lib/notices";

const ICONS = { slack: FaSlack, discord: FaDiscord };

export const ChatServiceIcon = ({ service }: { service: ChatService }) => {
  const Icon = ICONS[service];
  return <Icon aria-hidden className="size-4 shrink-0" />;
};

const EVENTS: { value: NoticeStatus; label: string }[] = [
  { value: "completed", label: "A run finishes" },
  { value: "failed", label: "A run stops with an error" },
  { value: "waiting", label: "A run needs an answer or approval" },
  { value: "budget", label: "A run reaches the monthly budget" },
];

type TestResult = { ok: true } | { ok: false; error: string };

const sendTest = async (id: string): Promise<TestResult> => {
  try {
    const response = await fetch("/api/settings/webhooks/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const body = (await response.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
    } | null;
    return response.ok && body?.ok
      ? { ok: true }
      : { ok: false, error: body?.error ?? "The test didn't finish." };
  } catch {
    return {
      ok: false,
      error: "The test didn't finish. Check your connection and try again.",
    };
  }
};

const ago = (time: number) =>
  formatDistanceToNowStrict(time, { addSuffix: true });

const describeState = (webhook: PublicChatWebhook) => {
  if (webhook.gone) return "Turned off: the webhook no longer works";
  if (!webhook.enabled) return "Off";
  if (webhook.lastError) return "The last message didn't arrive";
  if (webhook.events.length === 0) return "No events chosen";
  if (webhook.scope === "projects" && webhook.projectIds.length === 0) {
    return "No projects chosen";
  }
  if (webhook.lastSentAt) return `Last message ${ago(webhook.lastSentAt)}`;
  return "No messages yet";
};

/** One webhook: its switch and state, and under it what it is told about. */
export const ChatWebhookRow = ({
  webhook,
  projects,
  open,
  onOpenChange,
  onEdit,
  onRemoved,
}: {
  webhook: PublicChatWebhook;
  projects: Doc<"projects">[] | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: () => void;
  onRemoved: () => void;
}) => {
  const id = useId();
  const update = useMutation(api.chatWebhooks.update);
  const remove = useMutation(api.chatWebhooks.remove);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  /** The choices as ticked here, ahead of what is saved. */
  const [draft, setDraft] = useState<Partial<
    Pick<PublicChatWebhook, "events" | "scope" | "projectIds">
  > | null>(null);
  const { events, scope, projectIds } = { ...webhook, ...draft };

  const service = CHAT_SERVICE_NAMES[webhook.service];
  const title = webhook.name ?? service;
  const hasProblem = webhook.gone || webhook.lastError !== null;
  const error = testError ?? webhook.lastError;

  const failed = (cause: unknown) =>
    toast.error(
      getMutationErrorMessage(cause, "Couldn't save that. Try again."),
    );
  const change = (patch: Omit<Parameters<typeof update>[0], "id">) =>
    update({ id: webhook._id, ...patch }).catch(failed);
  const changeDraft = (next: NonNullable<typeof draft>) => {
    const merged = { ...draft, ...next };
    setDraft(merged);
    // No project at all isn't a choice: it waits for the first one.
    const incomplete =
      merged.scope === "projects" &&
      (merged.projectIds ?? webhook.projectIds).length === 0;
    if (incomplete && !next.events) return;
    void change(next.events ? { events: next.events } : next).finally(() =>
      // Ticked on meanwhile: a later save settles that.
      setDraft((current) =>
        current === merged && !incomplete ? null : current,
      ),
    );
  };

  const test = async () => {
    if (testing) return;
    setTesting(true);
    setTested(false);
    setTestError(null);
    const result = await sendTest(webhook._id);
    setTesting(false);
    setTested(result.ok);
    if (!result.ok) setTestError(result.error);
  };

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-14 min-w-0 items-center gap-2 py-2 pr-3 pl-2 sm:gap-3">
        <button
          type="button"
          data-webhook={webhook._id}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => onOpenChange(!open)}
          className="hover:bg-muted/50 focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2"
        >
          <span
            className={cn(
              "bg-muted/70 flex size-8 shrink-0 items-center justify-center rounded-md",
              !webhook.enabled && "opacity-50",
            )}
          >
            <ChatServiceIcon service={webhook.service} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[13px] font-medium" title={title}>
              {title}
              {webhook.name && <span className="sr-only">, {service}</span>}
            </span>
            <span className="text-muted-foreground flex min-w-0 items-start gap-1 text-xs">
              {hasProblem && (
                <CircleAlertIcon
                  aria-hidden
                  className="text-warning mt-0.5 size-3 shrink-0"
                />
              )}
              <span className="min-w-0 sm:truncate">
                {describeState(webhook)}
              </span>
            </span>
          </span>
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-4 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
        </button>
        <Switch
          checked={webhook.enabled}
          aria-label={`Send messages to ${title}`}
          onCheckedChange={(enabled) => {
            setTestError(null);
            void change({ enabled });
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButton}
              variant="ghost"
              size="icon-sm"
              aria-label={`More for ${title}`}
            >
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>
              <PencilIcon />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setConfirmRemove(true)}
            >
              <Trash2Icon />
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {open && (
        <div
          id={`${id}-body`}
          className="flex min-w-0 flex-col gap-4 px-4 pt-1 pb-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs">
              {service} webhook ending in{" "}
              <code className="font-mono">{webhook.hint}</code>
            </span>
            <Button
              variant="outline"
              size="sm"
              // Not `disabled`: that would drop the keyboard focus.
              aria-disabled={testing}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
              onClick={() => void test()}
            >
              {testing && <Spinner className="size-3.5" />}
              {testing ? "Sending…" : "Send a test"}
            </Button>
          </div>

          <div role="status" className="empty:hidden">
            {!testing && tested && !error && (
              <p className="bg-muted/50 text-muted-foreground flex items-start gap-1.5 rounded-md px-2.5 py-2 text-xs leading-relaxed">
                <CheckIcon
                  aria-hidden
                  className="text-success mt-px size-3.5 shrink-0"
                />
                Test sent. Look for it in {service}.
              </p>
            )}
            {!testing && error && (
              <p className="bg-warning/10 flex items-start gap-1.5 rounded-md px-2.5 py-2 text-xs leading-relaxed">
                <CircleAlertIcon
                  aria-hidden
                  className="text-warning mt-px size-3.5 shrink-0"
                />
                <span className="min-w-0 break-words">
                  {error}
                  {!testError && webhook.lastErrorAt !== null && (
                    <span className="text-muted-foreground whitespace-nowrap">
                      {" "}
                      {ago(webhook.lastErrorAt)}
                    </span>
                  )}
                  {webhook.gone && (
                    <span className="text-muted-foreground block">
                      Make a new webhook in {service}, then choose Edit and
                      paste its address.
                    </span>
                  )}
                </span>
              </p>
            )}
          </div>

          <fieldset className="flex min-w-0 flex-col gap-1">
            <legend className="mb-1 text-[13px] font-medium">
              Send a message when
            </legend>
            {EVENTS.map(({ value, label }) => (
              <label
                key={value}
                className="hover:bg-muted/60 -mx-2 flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-[13px] pointer-coarse:min-h-10"
              >
                <Checkbox
                  checked={events.includes(value)}
                  onCheckedChange={(checked) =>
                    changeDraft({
                      events:
                        checked === true
                          ? [...events, value]
                          : events.filter((event) => event !== value),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Runs</span>
            <Segmented
              label="Runs"
              value={webhook.runs}
              options={[
                { value: "all", label: "All my runs" },
                { value: "scheduled", label: "Only scheduled" },
              ]}
              onChange={(runs) => void change({ runs })}
            />
            <p className="text-faint-foreground text-xs leading-relaxed">
              {webhook.runs === "all"
                ? "Runs you start and runs of your scheduled tasks."
                : "Only threads a scheduled task started."}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Projects</span>
            <ScopeField
              scope={scope}
              projectIds={projectIds}
              projects={projects}
              onChange={(nextScope, nextIds) =>
                changeDraft({ scope: nextScope, projectIds: nextIds })
              }
            />
            {scope === "projects" && projectIds.length === 0 && (
              <p className="text-muted-foreground text-xs">
                Choose at least one project. Until then nothing changes.
              </p>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menuButton.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              Remove {title}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Flint stops sending messages there and deletes the saved address.
              The webhook itself stays in {service} until you delete it there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove({ id: webhook._id })
                  .then(() => {
                    toast.success(`${title} removed`);
                    onRemoved();
                  })
                  .catch(failed)
              }
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
