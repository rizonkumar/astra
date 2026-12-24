"use client";

import { HammerIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { errorText } from "@/lib/error-text";
import { toastError } from "@/features/settings/lib/toast-error";

import { useAgentActions } from "../hooks/use-agent-actions";
import { useComposerStore } from "../store/use-composer-store";
import type { Message } from "../types";
import { useTimeline } from "./timeline-context";

type Proposal = NonNullable<Message["proposal"]>;

const CHANGE_LABEL: Record<Proposal["files"][number]["change"], string> = {
  create: "New",
  edit: "Edit",
  delete: "Delete",
};

/**
 * A Plan-mode reply's plan: title, summary, numbered steps and the files it
 * touches. Build starts an Agent-mode run that carries the plan out.
 */
export const PlanProposalCard = ({
  message,
  proposal,
  disabled,
}: {
  message: Message;
  proposal: Proposal;
  /** A reply is running in the thread. */
  disabled: boolean;
}) => {
  const { sendMessage } = useAgentActions();
  const { canEdit } = useTimeline();
  const { chatModel } = useAiSettings();
  const setMode = useComposerStore((store) => store.setMode);
  const [building, setBuilding] = useState(false);

  const build = async () => {
    setBuilding(true);
    try {
      await sendMessage({
        conversationId: message.conversationId,
        message: `Build the plan: ${proposal.title}`,
        modelRef: chatModel,
        mode: "agent",
        buildsPlan: message._id,
      });
      setMode("agent");
    } catch (error) {
      toastError(errorText(error));
    } finally {
      setBuilding(false);
    }
  };

  return (
    <section
      aria-label="Proposed plan"
      className="border-border/70 bg-muted/30 flex flex-col gap-3 rounded-lg border p-3"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-[13px] font-medium">{proposal.title}</h3>
        {proposal.summary && (
          <p className="text-muted-foreground text-[13px]">
            {proposal.summary}
          </p>
        )}
      </header>

      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px]">
        {proposal.steps.map((step, index) => (
          <li key={index}>
            <span>{step.title}</span>
            {step.detail && (
              <span className="text-muted-foreground block">{step.detail}</span>
            )}
          </li>
        ))}
      </ol>

      {proposal.files.length > 0 && (
        <ul aria-label="Files" className="flex flex-col gap-1">
          {proposal.files.map((file) => (
            <li
              key={`${file.change}:${file.path}`}
              className="flex min-w-0 items-baseline gap-2 text-xs"
            >
              <span className="text-faint-foreground w-10 shrink-0">
                {CHANGE_LABEL[file.change]}
              </span>
              <code className="truncate font-mono">{file.path}</code>
              {file.note && (
                <span className="text-muted-foreground truncate">
                  {file.note}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            onClick={() => void build()}
            disabled={disabled || building}
            title={
              disabled ? "Wait for the running reply to finish" : undefined
            }
          >
            <HammerIcon aria-hidden />
            Build
          </Button>
        </div>
      )}
    </section>
  );
};
