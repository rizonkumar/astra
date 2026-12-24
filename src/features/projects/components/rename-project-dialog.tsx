"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { errorText } from "@/lib/error-text";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { useRenameProject } from "../hooks/use-projects";

interface RenameProjectDialogProps {
  project: Doc<"projects"> | null;
  onOpenChange: (open: boolean) => void;
}

const RenameForm = ({
  project,
  onDone,
}: {
  project: Doc<"projects">;
  onDone: () => void;
}) => {
  const renameProject = useRenameProject();
  const fieldId = useId();
  const [name, setName] = useState(project.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  const rename = async () => {
    if (!trimmed || pending) return;
    if (trimmed === project.name) return onDone();
    setPending(true);
    setError(null);
    try {
      await renameProject({ id: project._id, name: trimmed });
      onDone();
    } catch (cause) {
      setError(errorText(cause, "Couldn't rename the project. Try again."));
      setPending(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void rename();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={fieldId}>Name</Label>
        <Input
          id={fieldId}
          autoFocus
          value={name}
          maxLength={100}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : undefined}
        />
        {error && (
          <p
            id={`${fieldId}-error`}
            role="alert"
            className="text-destructive text-xs"
          >
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!trimmed || pending}>
          {pending && <Spinner className="size-3.5" />}
          Rename project
        </Button>
      </DialogFooter>
    </form>
  );
};

export const RenameProjectDialog = ({
  project,
  onOpenChange,
}: RenameProjectDialogProps) => (
  <Dialog open={project !== null} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Rename project</DialogTitle>
      </DialogHeader>
      {project ? (
        <RenameForm
          key={project._id}
          project={project}
          onDone={() => onOpenChange(false)}
        />
      ) : null}
    </DialogContent>
  </Dialog>
);
