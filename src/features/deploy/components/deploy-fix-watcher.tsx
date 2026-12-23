"use client";

import { useQuery } from "convex/react";
import { useEffect } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import {
  openDeployDialog,
  useDeployDialog,
  type DeployFix,
} from "../store/use-deploy-dialog";

const TOAST_MS = 20_000;

/** Offers to deploy again once the agent finished fixing a failed deploy. */
const Watch = ({ fix }: { fix: DeployFix }) => {
  const state = useQuery(api.deployments.fixState, { id: fix.deploymentId });
  useEffect(() => {
    if (state === undefined) return;
    const { projectId, deploymentId, setFix } = useDeployDialog.getState();
    if (state === null) {
      setFix(null);
      return;
    }
    if (state.state !== "done" || fix.announced) return;
    setFix({ ...fix, announced: true });
    // An open dialog on this deploy already says so.
    if (projectId && deploymentId === fix.deploymentId) return;
    toast.success("The agent finished fixing the deploy", {
      id: `deploy-fix-${fix.deploymentId}`,
      duration: TOAST_MS,
      action: {
        label: "Deploy again…",
        onClick: () => openDeployDialog(fix.projectId, fix.deploymentId),
      },
    });
  }, [state, fix]);
  return null;
};

export const DeployFixWatcher = () => {
  const fix = useDeployDialog((store) => store.fix);
  return fix && <Watch key={fix.deploymentId} fix={fix} />;
};
