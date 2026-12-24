"use client";

import { useQuery } from "convex/react";
import { MessageSquareIcon, RocketIcon, WrenchIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/disabled-reason";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useNow } from "@/features/agent/hooks/use-now";
import { useOpenThread } from "@/features/conversations/hooks/use-open-thread";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useFixDeploy } from "../hooks/use-fix-deploy";
import { currentLogState, failureHint, isFixable } from "../lib/failure";
import { startDeploy } from "../lib/requests";

const FIX_NOTE = {
  waiting: "The request is in the thread. Send it to start the fix.",
  working: "The agent is working on a fix.",
  done: "The agent is done. Deploy again to publish its changes.",
  stopped: "The agent stopped before it finished.",
} as const;

/**
 * What to do about a failed deploy: have the agent fix the code, follow its
 * run, and deploy again with the same settings.
 */
export const DeployFailureActions = ({
  deployment,
  deploying,
  onStarted,
  onSettings,
  onToThread,
}: {
  deployment: Doc<"deployments">;
  /** Another deploy of this project is running. */
  deploying: boolean;
  onStarted: (id: Id<"deployments">) => void;
  /** Back to the form, for deploys whose settings weren't kept. */
  onSettings: () => void;
  /** The dialog closes for a thread, whose composer takes focus. */
  onToThread: () => void;
}) => {
  const { projectId, settings } = deployment;
  const aiFeatures = useAiFeatures();
  const now = useNow(15_000);
  const fixState = useQuery(api.deployments.fixState, { id: deployment._id });
  const { fix, starting } = useFixDeploy();
  const openThread = useOpenThread();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fixable = aiFeatures && isFixable(deployment);
  if (fixable && fixState === undefined) {
    return <Skeleton aria-hidden className="h-8 w-36" />;
  }
  const current = fixable ? (fixState ?? null) : null;
  const logLoading = currentLogState(deployment, now) === "loading";
  const canRedeploy =
    !fixable || current?.state === "done" || current?.state === "stopped";
  // The same token would be refused again.
  const needsToken = deployment.failure === "auth";
  // One main action: what most likely gets the site live.
  const redeployFirst = !needsToken && (!fixable || current?.state === "done");

  const redeploy = async () => {
    if (!settings) {
      onSettings();
      return;
    }
    setPending(true);
    setError(null);
    try {
      const id = await startDeploy({
        projectId,
        target: deployment.target,
        name: deployment.name,
        settings,
        includeEnv: deployment.includeEnv ?? false,
      });
      onStarted(id);
    } catch (cause) {
      setError(errorText(cause));
      setPending(false);
    }
  };

  const hint = failureHint(deployment);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {(current || hint) && (
        <p
          role="status"
          className="text-muted-foreground flex items-center gap-1.5 text-xs leading-relaxed"
        >
          {current?.state === "working" && <Spinner className="size-3.5" />}
          {current ? FIX_NOTE[current.state] : hint}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-xs leading-relaxed">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 max-sm:*:flex-1">
        {needsToken && (
          <Button
            type="button"
            size="sm"
            onClick={() => openSettings("providers", deployment.target)}
            className="pointer-coarse:h-10"
          >
            Open Settings
          </Button>
        )}
        {canRedeploy && (
          <DisabledReason
            reason={deploying && "Another deploy is still running"}
          >
            <Button
              type="button"
              size="sm"
              variant={redeployFirst ? "default" : "outline"}
              disabled={pending || deploying}
              onClick={() => void redeploy()}
              className="pointer-coarse:h-10"
            >
              {pending ? <Spinner className="size-3.5" /> : <RocketIcon />}
              {pending ? "Starting…" : "Deploy again"}
            </Button>
          </DisabledReason>
        )}
        {current && (
          <Button
            type="button"
            size="sm"
            variant={redeployFirst ? "outline" : "default"}
            onClick={() => {
              onToThread();
              openThread({ _id: current.threadId, projectId });
            }}
            className="pointer-coarse:h-10"
          >
            <MessageSquareIcon />
            Open thread
          </Button>
        )}
        {fixable && !current && (
          <Button
            type="button"
            size="sm"
            disabled={starting || logLoading}
            onClick={async () => {
              if (await fix(deployment)) onToThread();
            }}
            className="pointer-coarse:h-10"
          >
            {starting ? <Spinner className="size-3.5" /> : <WrenchIcon />}
            Fix with agent
          </Button>
        )}
      </div>
    </div>
  );
};
