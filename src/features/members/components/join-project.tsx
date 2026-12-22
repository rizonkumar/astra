"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { DASHBOARD_HREF } from "@/lib/routes";

import { api } from "../../../../convex/_generated/api";

/** Where an invite link leads: who invited you to what, and Join. */
export const JoinProject = ({ token }: { token: string }) => {
  const router = useRouter();
  const projectHref = useProjectHref();
  const invite = useQuery(api.members.invite, { token });
  const accept = useMutation(api.members.accept);
  const [joining, setJoining] = useState(false);

  if (invite === undefined) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center"
        role="status"
        aria-label="Loading the invite"
      >
        <Spinner className="text-muted-foreground" />
      </div>
    );
  }
  if (invite === null) {
    return (
      <StatusScreen
        code="Invite"
        title="This invite link is off"
        description="It ran out or was turned off. Ask the person who sent it for a new one."
      >
        <Button asChild>
          <Link href={DASHBOARD_HREF}>Back to projects</Link>
        </Button>
      </StatusScreen>
    );
  }

  const { projectId, projectName, invitedBy, role, currentRole } = invite;
  // A link to view adds nothing for someone who can edit.
  const alreadyIn =
    currentRole !== null && !(currentRole === "viewer" && role === "editor");
  if (alreadyIn && !joining) {
    return (
      <StatusScreen
        code="Invite"
        title={`You're already in ${projectName}`}
        description="Open it, or go back to your projects."
      >
        <Button asChild>
          <Link href={projectHref(projectId)}>Open project</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href={DASHBOARD_HREF}>Back to projects</Link>
        </Button>
      </StatusScreen>
    );
  }

  const join = async () => {
    setJoining(true);
    try {
      router.replace(projectHref(await accept({ token })));
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't join. Try again."));
      setJoining(false);
    }
  };

  return (
    <StatusScreen
      code="Invite"
      title={`Join ${projectName}`}
      description={`${invitedBy} invited you to ${
        role === "editor"
          ? "work on this project. You can change files and use the agent, with your own model keys."
          : "view this project. You can read its files and threads, and run the preview."
      }`}
    >
      <Button disabled={joining} onClick={() => void join()}>
        {joining && <Spinner />}
        Join project
      </Button>
      <Button variant="outline" asChild>
        <Link href={DASHBOARD_HREF}>Not now</Link>
      </Button>
    </StatusScreen>
  );
};
