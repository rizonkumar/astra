"use client";

import { useClerk } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import ky from "ky";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { api } from "../../../../convex/_generated/api";
import { getApiErrorMessage } from "../utils/api-error";
import type { Id } from "../../../../convex/_generated/dataModel";

const formSchema = z.object({
  repoName: z
    .string()
    .trim()
    .min(1, "Repository name is required")
    .max(100, "Repository name is too long")
    .regex(
      /^[A-Za-z0-9._-]+$/,
      "Use letters, numbers, dots, dashes or underscores",
    ),
  visibility: z.enum(["public", "private"]),
  description: z.string().trim().max(350, "Description is too long"),
});

type FormValues = z.infer<typeof formSchema>;
type FormErrors = Partial<Record<keyof FormValues, string>>;

const toRepoName = (name: string) =>
  name.trim().replace(/[^A-Za-z0-9._-]+/g, "-");

const errorMessage = (error: unknown) =>
  getApiErrorMessage(error, "Unable to export. Please try again.");

const postExportAction = (path: "cancel" | "reset", projectId: string) =>
  ky.post(`/api/github/export/${path}`, { json: { projectId } });

interface ExportFormProps {
  projectId: Id<"projects">;
  projectName: string;
  onConnectGithub: () => void;
}

const ExportForm = ({
  projectId,
  projectName,
  onConnectGithub,
}: ExportFormProps) => {
  const [values, setValues] = useState<FormValues>({
    repoName: toRepoName(projectName),
    visibility: "private",
    description: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = formSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: FormErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FormValues;
        fieldErrors[key] ??= issue.message;
      }
      setErrors(fieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      await ky.post("/api/github/export", {
        json: {
          projectId,
          ...parsed.data,
          description: parsed.data.description || undefined,
        },
      });
    } catch (error) {
      const message = errorMessage(error);
      if (message.includes("Connect your GitHub")) {
        toast.error(message, {
          action: { label: "Connect", onClick: onConnectGithub },
        });
      } else {
        toast.error(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-medium">Export to GitHub</h4>
        <p className="text-muted-foreground text-xs">
          Push this project to a new or existing repository on your account.
        </p>
      </div>

      <Field data-invalid={Boolean(errors.repoName)}>
        <FieldLabel htmlFor="export-repo-name">Repository name</FieldLabel>
        <Input
          id="export-repo-name"
          value={values.repoName}
          onChange={(event) => update("repoName", event.target.value)}
          aria-invalid={Boolean(errors.repoName)}
          placeholder="my-project"
          className="font-mono"
          autoComplete="off"
        />
        <FieldError>{errors.repoName}</FieldError>
      </Field>

      <Field>
        <FieldLabel htmlFor="export-visibility">Visibility</FieldLabel>
        <Select
          value={values.visibility}
          onValueChange={(value: FormValues["visibility"]) =>
            update("visibility", value)
          }
        >
          <SelectTrigger id="export-visibility" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="private">Private</SelectItem>
            <SelectItem value="public">Public</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <Field data-invalid={Boolean(errors.description)}>
        <FieldLabel htmlFor="export-description">Description</FieldLabel>
        <Textarea
          id="export-description"
          value={values.description}
          onChange={(event) => update("description", event.target.value)}
          aria-invalid={Boolean(errors.description)}
          placeholder="Optional"
          rows={2}
        />
        <FieldError>{errors.description}</FieldError>
      </Field>

      <Button type="submit" size="sm" disabled={isSubmitting}>
        {isSubmitting && <Spinner />}
        {isSubmitting ? "Starting export…" : "Export repository"}
      </Button>
    </form>
  );
};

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
      toast.error(errorMessage(error));
    } finally {
      setIsWorking(false);
    }
  };

  const connectGithub = () => {
    setOpen(false);
    openUserProfile();
  };

  const renderContent = () => {
    if (!project) {
      return (
        <div className="flex justify-center py-6">
          <Spinner className="text-muted-foreground" />
        </div>
      );
    }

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
