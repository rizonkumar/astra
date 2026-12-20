import { AlertCircleIcon, FolderCodeIcon, Loader2Icon } from "lucide-react";
import { FaGithub } from "react-icons/fa";

import { cn } from "@/lib/utils";

import type { Doc } from "../../../../convex/_generated/dataModel";

/** Leading icon for a project row: where it came from, or its import state. */
export const getProjectIcon = (
  project: Pick<Doc<"projects">, "importStatus">,
  className?: string,
) => {
  const iconClassName = cn(
    "text-muted-foreground size-4 shrink-0 stroke-[1.5]",
    className,
  );

  switch (project.importStatus) {
    case "importing":
      return <Loader2Icon className={cn(iconClassName, "animate-spin")} />;
    case "failed":
      return (
        <AlertCircleIcon className={cn(iconClassName, "text-destructive")} />
      );
    case "completed":
      return <FaGithub className={iconClassName} />;
    default:
      return <FolderCodeIcon className={iconClassName} />;
  }
};
