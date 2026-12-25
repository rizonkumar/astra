"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { leaveUnsaved, useUnsavedChanges } from "@/components/unsaved-changes";

import type { PublicChatWebhook } from "../../../../convex/chatWebhooks";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  CHAT_SERVICE_NAMES,
  MAX_WEBHOOK_NAME,
  type ChatService,
} from "../../../../convex/lib/chatWebhooks";
import { parseWebhookUrl } from "../lib/webhook-url";

const HELP: Record<ChatService, { href: string; start: string }> = {
  slack: {
    href: "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/",
    start: "https://hooks.slack.com/services/…",
  },
  discord: {
    href: "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks",
    start: "https://discord.com/api/webhooks/…",
  },
};

/** Adds a webhook, or changes the name and address of one. */
export const ChatWebhookForm = ({
  service,
  webhook,
  onDone,
  onSaved,
}: {
  service: ChatService;
  webhook?: PublicChatWebhook;
  onDone: () => void;
  onSaved: (id: Id<"chatWebhooks">) => void;
}) => {
  const id = useId();
  const [name, setName] = useState(webhook?.name ?? "");
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = CHAT_SERVICE_NAMES[service];
  const { href, start } = HELP[service];

  useUnsavedChanges(
    "settings",
    url !== "" || name !== (webhook?.name ?? ""),
    "This webhook hasn't been saved.",
  );
  const cancel = () => leaveUnsaved("settings", onDone);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (url.trim() && !parseWebhookUrl(url)) {
      setError(
        `That isn't an incoming webhook. Copy the whole address, starting with ${start.slice(0, -1)}`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/settings/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(webhook && { id: webhook._id }),
          name: name.trim(),
          ...(url.trim() && { url: url.trim() }),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        id?: Id<"chatWebhooks">;
        error?: string;
      };
      if (!response.ok || !body.id) {
        setError(body.error ?? "Couldn't save it. Try again.");
        setSaving(false);
        return;
      }
      onSaved(body.id);
      onDone();
    } catch {
      setError("Couldn't save it. Check your connection and try again.");
      setSaving(false);
    }
  };

  return (
    <form
      data-own-escape
      onSubmit={submit}
      onKeyDown={(event) => {
        if (isComposingKey(event.nativeEvent)) return;
        if (event.key === "Escape" && !saving) {
          event.stopPropagation();
          cancel();
        }
      }}
      aria-label={webhook ? `Edit ${label} webhook` : `Add ${label}`}
      className="flex min-w-0 flex-col gap-3 px-4 py-3"
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={`${id}-url`} className="text-[13px]">
            {label} webhook address
          </Label>
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring -mr-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
          >
            How to get one
            <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <Input
          id={`${id}-url`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setError(null);
          }}
          placeholder={webhook ? `Saved, ends in ${webhook.hint}` : start}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          className="font-mono"
        />
        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-destructive text-xs break-words"
          >
            {error}
          </p>
        ) : (
          <p id={`${id}-hint`} className="text-faint-foreground text-xs">
            {webhook
              ? "Leave it empty to keep the saved address."
              : "Anyone with this address can post to the channel, so Flint stores it encrypted."}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-name`} className="text-[13px]">
          Name <span className="text-faint-foreground">(optional)</span>
        </Label>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          value={name}
          maxLength={MAX_WEBHOOK_NAME}
          placeholder="#agent-runs"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" onClick={cancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={saving || (!webhook && !url.trim())}
        >
          {saving && <Spinner className="size-3.5" />}
          {webhook ? "Save" : `Add ${label}`}
        </Button>
      </div>
    </form>
  );
};
