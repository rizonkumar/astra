"use client";

import { useClerk } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import ky from "ky";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getExportErrorMessage } from "../utils/api-error";

const postExportAction = (path: "cancel" | "reset", projectId: string) =>
  ky.post(`/api/github/export/${path}`, { json: { projectId } });

const LoadingPanel = () => (
  <div className="flex justify-center py-6">
    <Spinner className="text-muted-foreground" />
  </div>
);

/** The form (and its validation) loads when the popover first opens. */
const ExportForm = dynamic(
  () => import("./export-form").then((module) => module.ExportForm),
  { loading: LoadingPanel },
);

interface StatusPanelProps {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}

const StatusPanel = ({
  icon,
  title,
  description,
  children,
}: StatusPanelProps) => (
  <div
    className="flex flex-col items-center gap-3 text-center"
    aria-live="polite"
  >
    {icon}
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-muted-foreground text-xs">{description}</p>
    </div>
    <div className="flex w-full flex-col gap-2">{children}</div>
  </div>
);

const TriggerStatusIcon = ({ status }: { status?: string }) => {
  if (status === "exporting") return <Spinner className="size-3.5" />;
  if (status === "completed") {
    return <CircleCheckIcon className="text-success size-3.5" aria-hidden />;
  }
  if (status === "failed") {
    return (
      <CircleAlertIcon className="text-destructive size-3.5" aria-hidden />
    );
  }
  return null;
};

export const ExportPopover = ({ projectId }: { projectId: Id<"projects"> }) => {
  const project = useQuery(api.projects.getById, { id: projectId });
  const { openUserProfile } = useClerk();
  const [open, setOpen] = useState(false);
  const [isWorking, setIsWorking] = useState(false);

  const status = project?.exportStatus;

  const runAction = async (path: "cancel" | "reset") => {
    setIsWorking(true);
    try {
      await postExportAction(path, projectId);
    } catch (error) {
      toast.error(getExportErrorMessage(error));
    } finally {
      setIsWorking(false);
    }
  };

  const connectGithub = () => {
    setOpen(false);
    openUserProfile();
  };

  const renderContent = () => {
    if (!project) return <LoadingPanel />;

    if (status === "exporting") {
      return (
        <StatusPanel
          icon={<Spinner className="text-muted-foreground size-6" />}
          title="Exporting to GitHub"
          description="Creating blobs and pushing a commit. You can keep working."
        >
          <Button
            size="sm"
            variant="outline"
            disabled={isWorking}
            onClick={() => runAction("cancel")}
          >
            Cancel export
          </Button>
        </StatusPanel>
      );
    }

    if (status === "completed" && project.exportRepoUrl) {
      return (
        <StatusPanel
          icon={<CircleCheckIcon className="text-success size-6" aria-hidden />}
          title="Exported"
          description="Your project is on GitHub."
        >
          <Button size="sm" asChild>
            <a
              href={project.exportRepoUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLinkIcon />
              View repository
            </a>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isWorking}
            onClick={() => runAction("reset")}
          >
            Done
          </Button>
        </StatusPanel>
      );
    }

    if (status === "failed") {
      return (
        <StatusPanel
          icon={
            <CircleAlertIcon className="text-destructive size-6" aria-hidden />
          }
          title="Export failed"
          description="GitHub rejected the push or the connection dropped. Check the repository name and try again."
        >
          <Button
            size="sm"
            variant="outline"
            disabled={isWorking}
            onClick={() => runAction("reset")}
          >
            Try again
          </Button>
        </StatusPanel>
      );
    }

    return (
      <ExportForm
        projectId={projectId}
        projectName={project.name}
        onConnectGithub={connectGithub}
      />
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs"
          aria-label={
            status ? `Export to GitHub (${status})` : "Export to GitHub"
          }
        >
          <FaGithub className="size-3.5" aria-hidden />
          <span>Export</span>
          <TriggerStatusIcon status={status} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        {renderContent()}
      </PopoverContent>
    </Popover>
  );
};
