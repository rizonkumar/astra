"use client";

import { useMutation, useQuery } from "convex/react";
import {
  DatabaseIcon,
  SquareTerminalIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useAgentActions } from "@/features/conversations/hooks/use-agent-actions";
import type { Message } from "@/features/conversations/types";
import { deletions } from "@/features/database/lib/sql";
import { allowEntriesFor } from "@/lib/shell-command";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import { MCP_APPROVE, MCP_DENY } from "../../../../convex/lib/mcp";
import { McpServerIcon } from "./mcp-server-icon";

type Approval = NonNullable<NonNullable<Message["questions"]>["approval"]>;

/** The pending state of "Always allow", which answers Approve. */
const ALWAYS_ALLOW = "always";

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
 * things, or a shell command: what runs and its arguments, with Deny and
 * Approve (keys 1 and 2 when not typing, but not for a database). With an allow list, a command can
 * also be allowed from now on. Sent through the askUser answer route.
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
  const isCommand = approval.kind === "command";
  const isDatabase = approval.kind === "database";
  const deletes = isDatabase ? deletions(approval.args) : [];
  const settings = useQuery(api.settings.get, isCommand ? {} : "skip");
  const allowCommand = useMutation(api.settings.allowCommand);
  const canAlwaysAllow =
    settings?.commandApproval === "allowlist" &&
    allowEntriesFor(approval.args).length > 0;

  const send = async (choice: string) => {
    try {
      await answerQuestions({ messageId: message._id, answers: [choice] });
    } catch (error) {
      toast.error(errorText(error));
      setSending(null);
    }
  };
  const answer = async (choice: string) => {
    if (sending) return;
    setSending(choice);
    await send(choice);
  };

  /** Puts the command on the allow list, then approves it. */
  const alwaysAllow = async () => {
    if (sending) return;
    setSending(ALWAYS_ALLOW);
    try {
      await allowCommand({ command: approval.args });
    } catch {
      toast.error("Couldn't update the allow list. Try again.");
      setSending(null);
      return;
    }
    await send(MCP_APPROVE);
  };

  // The listener reads the latest `answer`, so it subscribes once.
  const answerRef = useRef(answer);
  useEffect(() => {
    answerRef.current = answer;
  });
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // A change to the user's data takes a click on the button that says so.
    if (isDatabase) return;
    const onKey = (event: KeyboardEvent) => {
      // The card may be in a pane that is closed or behind another one.
      const card = cardRef.current;
      if (!card?.checkVisibility() || card.closest("[inert]")) return;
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
  }, [isDatabase]);

  const args = approval.args.trim();
  const hasArgs = args && args !== "{}";

  return (
    <section
      ref={cardRef}
      aria-label={isCommand ? "Approve command" : `Approve ${approval.tool}`}
      className="bg-card edge-paper shadow-overlay flex flex-col gap-3 rounded-2xl p-3.5"
    >
      <header className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
        {isCommand ? (
          <SquareTerminalIcon
            aria-hidden
            className="size-3.5 shrink-0 stroke-[1.5]"
          />
        ) : isDatabase ? (
          <DatabaseIcon
            aria-hidden
            className="size-3.5 shrink-0 stroke-[1.5]"
          />
        ) : (
          <McpServerIcon preset={approval.preset} className="size-3.5" />
        )}
        <span className="truncate font-medium">{approval.server}</span>
        <span className="text-faint-foreground shrink-0">
          {isDatabase ? "change to approve" : "wants to run"}
        </span>
      </header>
      {!isCommand && (
        <p
          className={cn(
            "min-w-0 text-[13px] font-semibold",
            isDatabase ? "break-words" : "truncate font-mono",
          )}
        >
          {approval.tool}
        </p>
      )}
      {hasArgs ? (
        <pre
          tabIndex={0}
          aria-label={isCommand ? "Command" : isDatabase ? "SQL" : "Arguments"}
          className={cn(
            "bg-background/60 focus-visible:outline-ring max-h-40 overflow-auto rounded-md px-2.5 py-2 font-mono leading-relaxed break-words whitespace-pre-wrap focus-visible:outline-2",
            isCommand && "text-foreground text-[13px]",
            isDatabase && "text-foreground max-h-60 text-xs",
            !isCommand && !isDatabase && "text-muted-foreground text-[11px]",
          )}
        >
          {args}
        </pre>
      ) : (
        <p className="text-faint-foreground text-xs">No arguments.</p>
      )}
      {deletes.length > 0 && (
        <p className="text-warning flex items-start gap-1.5 text-xs">
          <TriangleAlertIcon
            aria-hidden
            className="mt-0.5 size-3 shrink-0 stroke-[1.5]"
          />
          This deletes from your database: {deletes.join(", ")}.
        </p>
      )}
      <footer className="flex flex-wrap items-center justify-end gap-1.5">
        {canAlwaysAllow && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground mr-auto pointer-coarse:h-10"
            disabled={sending !== null}
            onClick={() => void alwaysAllow()}
          >
            {sending === ALWAYS_ALLOW ? "Allowing…" : "Always allow"}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={sending !== null}
          onClick={() => void answer(MCP_DENY)}
        >
          Deny
          {!isDatabase && <Kbd className="hidden sm:inline-flex">1</Kbd>}
        </Button>
        <Button
          type="button"
          size="sm"
          className="rounded-full px-3.5"
          disabled={sending !== null}
          onClick={() => void answer(MCP_APPROVE)}
        >
          {sending === MCP_APPROVE ? "Approving…" : "Approve"}
          {!isDatabase && (
            <Kbd className="bg-primary-foreground/15 text-primary-foreground hidden border-transparent sm:inline-flex">
              2
            </Kbd>
          )}
        </Button>
      </footer>
    </section>
  );
};
