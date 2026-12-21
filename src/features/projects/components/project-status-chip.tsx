import { cn } from "@/lib/utils";

import {
  getProjectActivity,
  type ProjectStatusProject,
} from "../lib/project-status";

type Tone = "progress" | "error" | "done";

interface Status {
  label: string;
  tone: Tone;
  /** Longer explanation shown on hover. */
  detail?: string;
}

const toneClass: Record<Tone, string> = {
  progress: "text-foreground border-foreground/25",
  error: "text-destructive border-destructive/35",
  done: "text-muted-foreground border-border",
};

const getStatus = (project: ProjectStatusProject): Status | null => {
  switch (getProjectActivity(project)) {
    case "importing":
      return { label: "Importing", tone: "progress" };
    case "import-failed":
      return {
        label: "Import failed",
        tone: "error",
        detail: project.importError,
      };
    case "partial-import":
      return {
        label: "Partial import",
        tone: "progress",
        detail: project.importError,
      };
    case "exporting":
      return { label: "Exporting", tone: "progress" };
    case "export-failed":
      return { label: "Export failed", tone: "error" };
    case "exported":
      return { label: "On GitHub", tone: "done" };
    default:
      return null;
  }
};

interface ProjectStatusChipProps {
  project: ProjectStatusProject;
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
