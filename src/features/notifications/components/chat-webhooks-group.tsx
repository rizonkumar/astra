"use client";

import { useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { leaveUnsaved } from "@/components/unsaved-changes";
import {
  SettingsGroup,
  SettingsRow,
} from "@/features/settings/components/settings-row";

import { api } from "../../../../convex/_generated/api";
import {
  MAX_CHAT_WEBHOOKS,
  type ChatService,
} from "../../../../convex/lib/chatWebhooks";
import { ChatWebhookForm } from "./chat-webhook-form";
import { ChatServiceIcon, ChatWebhookRow } from "./chat-webhook-row";

interface ServerInfo {
  canStore: boolean;
  hasLinks: boolean;
}

/** What the server can do; undefined until it is known. */
const useServerInfo = () => {
  const [info, setInfo] = useState<ServerInfo>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/settings/webhooks", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ServerInfo | undefined) => setInfo(body))
      // Only hints depend on it; saving says itself what is wrong.
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return info;
};

const describeAdding = (info: ServerInfo | undefined, full: boolean) => {
  if (info && !info.canStore) {
    return "This server can't store webhooks: it has no encryption key.";
  }
  if (full) return `You have ${MAX_CHAT_WEBHOOKS}, the most you can add.`;
  return "Paste an incoming webhook's address. New ones hear about all your runs, also scheduled ones.";
};

/** Settings → Agent → Slack and Discord: messages about your own runs. */
export const ChatWebhooksGroup = () => {
  const webhooks = useQuery(api.chatWebhooks.list);
  const projects = useQuery(api.projects.get);
  const info = useServerInfo();
  const [adding, setAdding] = useState<ChatService | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** What takes the focus once a form is gone: a row, or an "add" button. */
  const focusNext = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const takeFocus = (target: string) => {
    const element = root.current?.querySelector<HTMLElement>(
      `[data-webhook="${target}"]`,
    );
    element?.focus();
    return Boolean(element);
  };
  // A new webhook's row can come a moment after its form closes.
  useEffect(() => {
    if (adding || editing || !focusNext.current) return;
    if (takeFocus(focusNext.current)) focusNext.current = null;
  }, [adding, editing, webhooks]);
  const full = (webhooks?.length ?? 0) >= MAX_CHAT_WEBHOOKS;

  const add = (service: ChatService, label: string) => (
    <Button
      variant="outline"
      size="sm"
      data-webhook={service}
      disabled={!webhooks || full || info?.canStore === false}
      onClick={() =>
        leaveUnsaved("settings", () => {
          setEditing(null);
          focusNext.current = service;
          setAdding(service);
        })
      }
    >
      <ChatServiceIcon service={service} />
      {label}
    </Button>
  );

  return (
    <div ref={root}>
      <SettingsGroup
        title="Slack and Discord"
        description="Get a message when a run of yours finishes, stops or needs you. It has the thread's title, the project, what happened and a link, never your code, prompts or replies."
      >
        {webhooks === undefined && (
          <div
            role="status"
            aria-label="Loading webhooks"
            className="flex min-h-14 items-center gap-3 px-4"
          >
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-4 w-40" />
          </div>
        )}
        {webhooks?.map((webhook) =>
          editing === webhook._id ? (
            <ChatWebhookForm
              key={webhook._id}
              service={webhook.service}
              webhook={webhook}
              onDone={() => setEditing(null)}
              onSaved={setOpen}
            />
          ) : (
            <ChatWebhookRow
              key={webhook._id}
              webhook={webhook}
              projects={projects}
              open={open === webhook._id}
              onOpenChange={(isOpen) => setOpen(isOpen ? webhook._id : null)}
              onEdit={() =>
                leaveUnsaved("settings", () => {
                  setAdding(null);
                  focusNext.current = webhook._id;
                  setEditing(webhook._id);
                })
              }
              onRemoved={() => takeFocus(webhook.service)}
            />
          ),
        )}
        {adding ? (
          <ChatWebhookForm
            key={adding}
            service={adding}
            onDone={() => setAdding(null)}
            onSaved={(id) => {
              focusNext.current = id;
              setOpen(id);
            }}
          />
        ) : (
          <SettingsRow
            label="Add a webhook"
            description={describeAdding(info, full)}
            keywords="slack discord webhook message notify notifications chat channel scheduled"
          >
            {add("slack", "Slack")}
            {add("discord", "Discord")}
          </SettingsRow>
        )}
        {info && !info.hasLinks && (webhooks?.length ?? 0) > 0 && (
          <p className="text-muted-foreground px-4 py-3 text-xs leading-relaxed">
            Messages have no link to the thread, because this server&apos;s
            public address isn&apos;t set. Whoever runs it can set{" "}
            <code className="font-mono text-[11px] break-words">
              NEXT_PUBLIC_APP_URL
            </code>
            .
          </p>
        )}
      </SettingsGroup>
    </div>
  );
};
