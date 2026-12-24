"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ColumnsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DiffStat,
  StatusGlyph,
} from "@/features/agent/components/thread-status";
import { agentHref } from "@/features/agent/lib/routes";
import { useAgentActions } from "@/features/conversations/hooks/use-agent-actions";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { getModelLabel } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";
import { useCanManageThread } from "@/features/members/hooks/use-people";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type Attempt = FunctionReturnType<
  typeof api.threadBoard.comparison
>[number];

// Without `ssr: false` what is around it would be hidden while it loads.
const ComparisonDialog = dynamic(
  () => import("./comparison-dialog").then((module) => module.ComparisonDialog),
  { ssr: false },
);

/** Keeps one try: the others are stopped and move to Recently deleted. */
const useKeepAttempt = (projectId: Id<"projects">, attempts: Attempt[]) => {
  const router = useRouter();
  const remove = useMutation(api.conversations.remove);
  const restore = useMutation(api.trash.restoreThread);
  const { cancelConversation } = useAgentActions();

  return async (kept: Attempt) => {
    const others = attempts.filter(({ _id }) => _id !== kept._id);
    try {
      for (const { _id, state } of others) {
        if (state === "working" || state === "needs_you") {
          await cancelConversation(_id);
        }
        await remove({ id: _id });
      }
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't keep that one"));
      return;
    }
    router.replace(agentHref(projectId, { thread: kept._id }));
    toast(`Kept ${getModelLabel(kept.modelRef)}`, {
      description: "The other try is in Recently deleted.",
      action: {
        label: "Undo",
        onClick: () =>
          void Promise.all(others.map(({ _id }) => restore({ id: _id }))).catch(
            () => toast.error("Couldn't bring the other try back"),
          ),
      },
    });
  };
};

/**
 * Above a thread that is one of two tries at the same task: switches between
 * them, compares their changes and keeps one. Nothing for other threads.
 */
export const ComparisonBar = ({
  projectId,
  threadId,
}: {
  projectId: Id<"projects">;
  threadId: Id<"conversations">;
}) => {
  const attempts =
    useQuery(api.threadBoard.comparison, { conversationId: threadId }) ?? [];
  const keep = useKeepAttempt(projectId, attempts);
  const canManage = useCanManageThread(projectId, threadId);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = attempts.find(({ _id }) => _id === threadId);
  if (!current) return null;

  const keepOne = (attempt: Attempt) => {
    if (busy) return;
    setBusy(true);
    setComparing(false);
    void keep(attempt).finally(() => setBusy(false));
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5">
      <nav aria-label="Tries at this task" className="flex min-w-0 gap-1">
        {attempts.map((attempt) => {
          const active = attempt._id === threadId;
          return (
            <Link
              key={attempt._id}
              href={agentHref(projectId, { thread: attempt._id })}
              replace
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-visible:outline-ring flex h-7 min-w-0 items-center gap-1.5 rounded-md pr-2 pl-1.5 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
                active
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
              )}
            >
              <StatusGlyph state={attempt.state} />
              <span className="truncate">
                {getModelLabel(attempt.modelRef)}
              </span>
              <DiffStat
                conversationId={attempt._id}
                className="max-sm:hidden"
              />
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-1">
        <Button variant="ghost" size="xs" onClick={() => setComparing(true)}>
          <ColumnsIcon />
          Compare
        </Button>
        {canManage && (
          <Button
            variant="secondary"
            size="xs"
            disabled={busy}
            onClick={() => keepOne(current)}
          >
            Keep this one
          </Button>
        )}
      </div>
      {comparing && (
        <ComparisonDialog
          attempts={attempts}
          onKeep={canManage ? keepOne : undefined}
          onOpenChange={setComparing}
        />
      )}
    </div>
  );
};
