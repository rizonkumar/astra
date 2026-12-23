"use client";

import { FileIcon, FolderOpenIcon, SparklesIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FaFigma, FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import {
  useCreateProject,
  useCreateProjectFromTemplate,
} from "@/features/projects/hooks/use-projects";
import { randomProjectName } from "@/features/projects/utils/random-project-name";
import { cn } from "@/lib/utils";

import { TEMPLATE_CATALOG, type TemplateId } from "../catalog";

type Choice = "blank" | TemplateId;

interface OptionCardProps {
  name: string;
  value: Choice;
  checked: boolean;
  title: string;
  stack: string;
  description: string;
  onSelect: (value: Choice) => void;
}

const OptionCard = ({
  name,
  value,
  checked,
  title,
  stack,
  description,
  onSelect,
}: OptionCardProps) => (
  <label
    className={cn(
      "has-focus-visible:outline-ring flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition-colors duration-(--duration-fast) has-focus-visible:outline-2 has-focus-visible:outline-offset-2",
      checked ? "bg-muted border-muted-foreground/40" : "hover:bg-muted/50",
    )}
  >
    <input
      type="radio"
      name={name}
      value={value}
      checked={checked}
      onChange={() => onSelect(value)}
      className="sr-only"
    />
    <span className="text-sm font-medium">{title}</span>
    <span className="text-muted-foreground font-mono text-[11px]">{stack}</span>
    <span className="text-muted-foreground text-xs leading-relaxed">
      {description}
    </span>
  </label>
);

interface StartProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Omitted while AI features are off: no "From a prompt". */
  onGenerate?: () => void;
  /** The same for "From Figma". */
  onFigma?: () => void;
  onImport: () => void;
  onOpenLocal?: () => void;
  /** Preselected starter, e.g. from a gallery card. */
  initialChoice?: Choice;
}

/**
 * "New project": a name plus where to start from (empty, or a starter
 * template), with shortcuts to the prompt and GitHub flows.
 */
export const StartProjectDialog = ({
  open,
  onOpenChange,
  ...rest
}: StartProjectDialogProps) => {
  const [isCreating, setIsCreating] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!isCreating) onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <StartProjectForm
          {...rest}
          onOpenChange={onOpenChange}
          isCreating={isCreating}
          setIsCreating={setIsCreating}
          close={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
};

interface StartProjectFormProps extends Omit<StartProjectDialogProps, "open"> {
  isCreating: boolean;
  setIsCreating: (creating: boolean) => void;
  close: () => void;
}

/**
 * The dialog's body. The dialog content unmounts when it closes, so this
 * starts fresh (new suggested name, the preselected starter) on every open.
 */
const StartProjectForm = ({
  onOpenChange,
  onGenerate,
  onFigma,
  onImport,
  onOpenLocal,
  initialChoice = "blank",
  isCreating,
  setIsCreating,
  close,
}: StartProjectFormProps) => {
  const router = useRouter();
  const groupName = useId();
  const nameId = useId();
  const createProject = useCreateProject();
  const createFromTemplate = useCreateProjectFromTemplate();
  const [choice, setChoice] = useState<Choice>(initialChoice);
  const [name, setName] = useState(randomProjectName);

  const switchTo = (openOther: () => void) => {
    onOpenChange(false);
    openOther();
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || isCreating) return;
    setIsCreating(true);
    try {
      const projectId =
        choice === "blank"
          ? await createProject({ name: trimmed })
          : await createFromTemplate({ templateId: choice, name: trimmed });
      onOpenChange(false);
      router.push(`/projects/${projectId}`);
    } catch (error) {
      toast.error(
        getMutationErrorMessage(
          error,
          "Couldn't create the project. Try again.",
        ),
      );
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New project</DialogTitle>
        <DialogDescription>
          Start empty or from a starter that runs in the preview right away.
        </DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={nameId}>Name</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={100}
            required
            disabled={isCreating}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <fieldset className="flex flex-col gap-2" disabled={isCreating}>
          <legend className="label-micro mb-2">Start from</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <OptionCard
              name={groupName}
              value="blank"
              checked={choice === "blank"}
              title="Empty project"
              stack="No files"
              description="A blank tree. Add files yourself or ask the agent."
              onSelect={setChoice}
            />
            {TEMPLATE_CATALOG.map((template) => (
              <OptionCard
                key={template.id}
                name={groupName}
                value={template.id}
                checked={choice === template.id}
                title={template.name}
                stack={template.stack}
                description={template.description}
                onSelect={setChoice}
              />
            ))}
          </div>
        </fieldset>

        <DialogFooter className="gap-2 sm:items-center">
          <div className="flex flex-wrap gap-1 sm:mr-auto">
            {onGenerate && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isCreating}
                onClick={() => switchTo(onGenerate)}
              >
                <SparklesIcon />
                From a prompt
              </Button>
            )}
            {onFigma && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isCreating}
                onClick={() => switchTo(onFigma)}
              >
                <FaFigma />
                From Figma
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isCreating}
              onClick={() => switchTo(onImport)}
            >
              <FaGithub />
              From GitHub
            </Button>
            {onOpenLocal ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isCreating}
                onClick={() => switchTo(onOpenLocal)}
              >
                <FolderOpenIcon />
                From a folder
              </Button>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={isCreating}
            onClick={() => close()}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim() || isCreating}>
            {isCreating ? <Spinner /> : <FileIcon />}
            {isCreating ? "Creating…" : "Create project"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
};
