"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useAgentActions } from "@/features/conversations/hooks/use-agent-actions";
import type { Message } from "@/features/conversations/types";

import { MCP_APPROVE, MCP_DENY } from "../../../../convex/lib/mcp";
import { McpServerIcon } from "./mcp-server-icon";

type Approval = NonNullable<NonNullable<Message["questions"]>["approval"]>;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT");

/** Layers that own the keyboard while open; 1 and 2 must not reach past them. */
const OPEN_LAYER =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';

/**
 * Above the composer while a run waits to call an MCP tool that can change
 * things: the server, the tool and its arguments, with Deny and Approve
 * (keys 1 and 2 when not typing). Sent through the askUser answer route.
 */
export const McpApprovalCard = ({
  message,
  approval,
}: {
  message: Message;
  approval: Approval;
}) => {
  const { answerQuestions } = useAgentActions();
  const [sending, setSending] = useState<string | null>(null);

  const answer = async (choice: string) => {
    if (sending) return;
    setSending(choice);
    try {
      await answerQuestions({ messageId: message._id, answers: [choice] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't send.");
      setSending(null);
    }
  };

  // The listener reads the latest `answer`, so it subscribes once.
  const answerRef = useRef(answer);
  useEffect(() => {
    answerRef.current = answer;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      if (document.querySelector(OPEN_LAYER)) return;
      if (event.key === "1") {
        event.preventDefault();
        void answerRef.current(MCP_DENY);
      } else if (event.key === "2") {
        event.preventDefault();
        void answerRef.current(MCP_APPROVE);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const args = approval.args.trim();
  const hasArgs = args && args !== "{}";

  return (
    <section
      aria-label={`Approve ${approval.tool}`}
      className="bg-card edge-paper shadow-overlay flex flex-col gap-3 rounded-2xl p-3.5"
    >
      <header className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
        <McpServerIcon preset={approval.preset} className="size-3.5" />
        <span className="truncate font-medium">{approval.server}</span>
        <span className="text-faint-foreground shrink-0">wants to run</span>
      </header>
      <p className="min-w-0 truncate font-mono text-[13px] font-semibold">
        {approval.tool}
      </p>
      {hasArgs ? (
        <pre
          tabIndex={0}
          aria-label="Arguments"
          className="bg-background/60 text-muted-foreground focus-visible:outline-ring max-h-40 overflow-auto rounded-md px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap focus-visible:outline-2"
        >
          {args}
        </pre>
      ) : (
        <p className="text-faint-foreground text-xs">No arguments.</p>
      )}
      <footer className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={sending !== null}
          onClick={() => void answer(MCP_DENY)}
        >
          Deny
          <Kbd className="hidden sm:inline-flex">1</Kbd>
        </Button>
        <Button
          type="button"
          size="sm"
          className="rounded-full px-3.5"
          disabled={sending !== null}
          onClick={() => void answer(MCP_APPROVE)}
        >
          {sending === MCP_APPROVE ? "Approving…" : "Approve"}
          <Kbd className="bg-primary-foreground/15 text-primary-foreground hidden border-transparent sm:inline-flex">
            2
          </Kbd>
        </Button>
      </footer>
    </section>
  );
};
