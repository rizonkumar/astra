"use client";

import { EyeIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePeople } from "../hooks/use-people";

/** In place of the composer for people who may only look. */
export const ViewerNote = ({
  projectId,
  className,
}: {
  projectId: Id<"projects">;
  className?: string;
}) => {
  const { people } = usePeople(projectId);
  return (
    <p
      className={cn(
        "bg-card edge-paper text-muted-foreground flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px] leading-5",
        className,
      )}
    >
      <EyeIcon aria-hidden className="mt-0.5 size-4 shrink-0 stroke-[1.5]" />
      You can view this project. To ask the agent or change files, ask{" "}
      {people?.owner.name ?? "the owner"} for edit access.
    </p>
  );
};
