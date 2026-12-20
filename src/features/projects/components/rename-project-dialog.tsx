"use client";

import { useId, useState } from "react";
import { toast } from "sonner";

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
  const trimmed = name.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmed) return;
        if (trimmed !== project.name) {
          renameProject({ id: project._id, name: trimmed }).catch(() =>
            toast.error("Couldn't rename the project"),
          );
        }
        onDone();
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
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!trimmed}>
          Save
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
