"use client";

import { useQuery } from "convex/react";
import { RocketIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isFinished } from "../lib/targets";
import { openDeployDialog } from "../store/use-deploy-dialog";

/** "Deploy" in the editor top bar, beside Share; spins while a deploy runs. */
export const DeployButton = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { isOwner } = useProjectAccess(projectId);
  const history = useQuery(
    api.deployments.list,
    isOwner ? { projectId } : "skip",
  );
  const latest = history?.[0];
  const running = latest !== undefined && !isFinished(latest.status);
  if (!isOwner) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => openDeployDialog(projectId)}
      className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs pointer-coarse:h-10"
      aria-label={running ? "Deploy (a deploy is running)" : "Deploy"}
    >
      {running ? (
        <Spinner className="size-3.5" aria-hidden />
      ) : (
        <RocketIcon className="size-3.5" aria-hidden />
      )}
      <span className="max-sm:sr-only">Deploy</span>
    </Button>
  );
};
