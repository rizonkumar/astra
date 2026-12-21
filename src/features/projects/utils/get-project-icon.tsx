import { AlertCircleIcon, FolderCodeIcon, Loader2Icon } from "lucide-react";
import { FaGithub } from "react-icons/fa";

import { StackMark } from "@/features/templates/components/stack-mark";
import { cn } from "@/lib/utils";

import type { Doc } from "../../../../convex/_generated/dataModel";

/**
 * Leading icon for a project: its import state while that matters, then its
 * stack (starter or detected on import), then where it came from.
 */
export const getProjectIcon = (
  project: Pick<Doc<"projects">, "importStatus" | "template" | "git">,
  className?: string,
) => {
  const iconClassName = cn(
    "text-muted-foreground size-4 shrink-0 stroke-[1.5]",
    className,
  );

  if (project.importStatus === "importing") {
    return <Loader2Icon className={cn(iconClassName, "animate-spin")} />;
  }
  if (project.importStatus === "failed") {
    return (
      <AlertCircleIcon className={cn(iconClassName, "text-destructive")} />
    );
  }
  if (project.template) {
    // Brand glyphs are filled; a stroke would close their counters.
    return (
      <StackMark
        template={project.template}
        className={cn("text-muted-foreground size-4", className)}
      />
    );
  }
  if (project.git || project.importStatus === "completed") {
    return <FaGithub className={iconClassName} />;
  }
  return <FolderCodeIcon className={iconClassName} />;
};
