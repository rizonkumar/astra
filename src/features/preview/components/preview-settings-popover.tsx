"use client";

import { useId, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { SlidersHorizontalIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  DEFAULT_DEV_COMMAND,
  DEFAULT_INSTALL_COMMAND,
  type PreviewSettings,
} from "../lib/preview-runtime";

interface PreviewSettingsPopoverProps {
  projectId: Id<"projects">;
  settings: Doc<"projects">["settings"];
  /** Called with the saved commands so the preview can restart with them. */
  onSave: (settings: PreviewSettings) => void;
}

export const PreviewSettingsPopover = ({
  projectId,
  settings,
  onSave,
}: PreviewSettingsPopoverProps) => {
  const id = useId();
  const updateSettings = useMutation(api.projects.updateSettings);
  const [open, setOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [installCommand, setInstallCommand] = useState("");
  const [devCommand, setDevCommand] = useState("");

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setInstallCommand(settings?.installCommand ?? "");
      setDevCommand(settings?.devCommand ?? "");
    }
    setOpen(next);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = {
      installCommand: installCommand.trim() || undefined,
      devCommand: devCommand.trim() || undefined,
    };
    setIsSaving(true);
    try {
      await updateSettings({ id: projectId, settings: next });
      setOpen(false);
      onSave(next);
    } catch {
      toast.error("Couldn't save preview settings");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Preview settings"
          title="Preview settings"
        >
          <SlidersHorizontalIcon strokeWidth={1.5} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Preview commands</h3>
            <p className="text-muted-foreground text-xs">
              Run inside the in-browser container. Leave empty for the default.
              Chain steps with <code className="font-mono">&amp;&amp;</code>.
            </p>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-install`}>Install</FieldLabel>
            <Input
              id={`${id}-install`}
              value={installCommand}
              onChange={(event) => setInstallCommand(event.target.value)}
              placeholder={DEFAULT_INSTALL_COMMAND}
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-dev`}>Dev server</FieldLabel>
            <Input
              id={`${id}-dev`}
              value={devCommand}
              onChange={(event) => setDevCommand(event.target.value)}
              placeholder={DEFAULT_DEV_COMMAND}
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
            <FieldDescription className="text-xs">
              Must start a server; the preview opens on its first port.
            </FieldDescription>
          </Field>
          <Button type="submit" size="sm" disabled={isSaving}>
            {isSaving && <Spinner />}
            Save and restart
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
};
