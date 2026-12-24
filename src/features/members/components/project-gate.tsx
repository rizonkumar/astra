"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";
import { useProject } from "@/features/projects/hooks/use-projects";
import { DASHBOARD_HREF } from "@/lib/routes";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePresence } from "../hooks/use-presence";
import { PeopleDialog } from "./lazy-people-dialog";

const Presence = ({
  projectId,
  inEditor,
}: {
  projectId: Id<"projects">;
  inEditor: boolean;
}) => {
  usePresence(projectId, inEditor);
  return null;
};

/**
 * Around an open project: shows it while the visitor may see it, closes it
 * when it is deleted or they are taken out of it, and tells the others in it
 * that they are here.
 */
export const ProjectGate = ({
  projectId,
  inEditor = false,
  children,
}: {
  projectId: Id<"projects">;
  /** The open file is shown to the others too. */
  inEditor?: boolean;
  children: ReactNode;
}) => {
  const project = useProject(projectId);
  if (project === null) {
    return (
      <StatusScreen
        code="404"
        besideNav={!inEditor}
        title="You can't open this project"
        description="It was deleted, or you no longer have access. Ask its owner for an invite link."
      >
        <Button asChild>
          <Link href={DASHBOARD_HREF}>Back to projects</Link>
        </Button>
      </StatusScreen>
    );
  }
  return (
    <>
      {children}
      <Presence key={projectId} projectId={projectId} inEditor={inEditor} />
      <PeopleDialog />
    </>
  );
};
