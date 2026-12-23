"use client";

import { useMutation } from "convex/react";
import { BookTextIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { FLINT_RULES_PATH } from "../../../../convex/lib/rules";
import { useOpenProjectFile } from "../hooks/use-project-rules";
import type { Message } from "../types";
import { useTimeline } from "./timeline-context";

/**
 * Under a reply to a correction: the rule the agent would keep for this
 * project. Save adds it to the rules file; until then nothing is stored.
 */
export const RuleOfferCard = ({
  message,
  offer,
}: {
  message: Pick<Message, "_id" | "projectId">;
  offer: NonNullable<Message["ruleOffer"]>;
}) => {
  const { canEdit } = useTimeline();
  const answer = useMutation(api.conversations.answerRuleOffer);
  const openFile = useOpenProjectFile(message.projectId);
  const [sending, setSending] = useState<"save" | "dismiss" | null>(null);
  const [savedAs, setSavedAs] = useState<Id<"files"> | null>(null);

  if (offer.status === "dismissed") return null;
  if (offer.status === "open" && !canEdit) return null;

  const send = async (save: boolean) => {
    setSending(save ? "save" : "dismiss");
    try {
      setSavedAs(await answer({ messageId: message._id, save }));
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Couldn't save the rule."));
    } finally {
      setSending(null);
    }
  };

  if (offer.status === "saved") {
    return (
      <p
        role="status"
        className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs"
      >
        <BookTextIcon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />
        <span className="min-w-0 truncate">
          Saved to{" "}
          {savedAs ? (
            <button
              type="button"
              onClick={() => openFile(savedAs)}
              className="text-foreground focus-visible:outline-ring rounded-sm font-mono underline-offset-2 hover:underline focus-visible:outline-2"
            >
              {FLINT_RULES_PATH}
            </button>
          ) : (
            <code className="font-mono">{FLINT_RULES_PATH}</code>
          )}
        </span>
      </p>
    );
  }

  return (
    <section
      aria-label="Suggested rule"
      className="border-border/70 bg-muted/30 flex flex-col gap-2.5 rounded-lg border p-3"
    >
      <header className="text-muted-foreground flex items-center gap-2 text-xs">
        <BookTextIcon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />
        Remember this for the project?
      </header>
      <p className="text-[13px] break-words">{offer.rule}</p>
      <footer className="flex justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="pointer-coarse:h-10"
          disabled={sending !== null}
          onClick={() => void send(false)}
        >
          Dismiss
        </Button>
        <Button
          type="button"
          size="sm"
          className="pointer-coarse:h-10"
          disabled={sending !== null}
          onClick={() => void send(true)}
        >
          {sending === "save" ? "Saving…" : "Save rule"}
        </Button>
      </footer>
    </section>
  );
};
