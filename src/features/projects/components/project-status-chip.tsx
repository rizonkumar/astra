import type { Doc } from "../../../../convex/_generated/dataModel";

import { cn } from "@/lib/utils";

type Tone = "progress" | "error" | "done";

interface Status {
  label: string;
  tone: Tone;
  /** Longer explanation shown on hover. */
  detail?: string;
}

type StatusProject = Pick<
  Doc<"projects">,
  "importStatus" | "importError" | "exportStatus"
>;

const toneClass: Record<Tone, string> = {
  progress: "text-foreground border-foreground/25",
  error: "text-destructive border-destructive/35",
  done: "text-muted-foreground border-border",
};

const getStatus = (project: StatusProject): Status | null => {
  if (project.importStatus === "importing")
    return { label: "Importing", tone: "progress" };
  if (project.importStatus === "failed")
    return {
      label: "Import failed",
      tone: "error",
      detail: project.importError,
    };
  if (project.importStatus === "completed" && project.importError)
    return {
      label: "Partial import",
      tone: "progress",
      detail: project.importError,
    };
  if (project.exportStatus === "exporting")
    return { label: "Exporting", tone: "progress" };
  if (project.exportStatus === "failed")
    return { label: "Export failed", tone: "error" };
  if (project.exportStatus === "completed")
    return { label: "On GitHub", tone: "done" };
  return null;
};

interface ProjectStatusChipProps {
  project: StatusProject;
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
      title={status.detail}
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
