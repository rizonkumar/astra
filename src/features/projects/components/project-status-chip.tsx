import type { Doc } from "../../../../convex/_generated/dataModel";

import { cn } from "@/lib/utils";

type Tone = "progress" | "error" | "done";

interface Status {
  label: string;
  tone: Tone;
}

const toneClass: Record<Tone, string> = {
  progress: "text-warning border-warning/30",
  error: "text-destructive border-destructive/35",
  done: "text-muted-foreground border-border",
};

const getStatus = (
  project: Pick<Doc<"projects">, "importStatus" | "exportStatus">,
): Status | null => {
  if (project.importStatus === "importing")
    return { label: "Importing", tone: "progress" };
  if (project.importStatus === "failed")
    return { label: "Import failed", tone: "error" };
  if (project.exportStatus === "exporting")
    return { label: "Exporting", tone: "progress" };
  if (project.exportStatus === "failed")
    return { label: "Export failed", tone: "error" };
  if (project.exportStatus === "completed")
    return { label: "On GitHub", tone: "done" };
  return null;
};

interface ProjectStatusChipProps {
  project: Pick<Doc<"projects">, "importStatus" | "exportStatus">;
  className?: string;
}

/** Text-first status chip; color only reinforces the label. */
export const ProjectStatusChip = ({
  project,
  className,
}: ProjectStatusChipProps) => {
  const status = getStatus(project);
  if (!status) return null;

  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-xs border px-1.5 font-mono text-[10.5px] font-medium tracking-[0.04em] uppercase",
        toneClass[status.tone],
        className,
      )}
    >
      {status.label}
    </span>
  );
};
