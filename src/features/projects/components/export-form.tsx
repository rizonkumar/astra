"use client";

import ky from "ky";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getExportErrorMessage } from "../utils/api-error";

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

export interface ExportFormProps {
  projectId: Id<"projects">;
  projectName: string;
  onConnectGithub: () => void;
}

export const ExportForm = ({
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
      const message = getExportErrorMessage(error);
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
