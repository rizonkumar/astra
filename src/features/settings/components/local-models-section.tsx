"use client";

import { ConvexError } from "convex/values";
import { RefreshCwIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { OllamaConnection } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { CopyCommand } from "./copy-command";

const STATUS: Record<OllamaConnection, { label: string; className: string }> = {
  running: { label: "Running", className: "text-success" },
  unreachable: { label: "Not running", className: "text-muted-foreground" },
  blocked: {
    label: "URL not allowed on this server",
    className: "text-warning",
  },
};

const OllamaUrlForm = ({
  current,
  placeholder,
}: {
  current: string | null;
  placeholder: string;
}) => {
  const { update } = useAiSettings();
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = value.trim() !== (current ?? "");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await update({ ollamaBaseUrl: value.trim() || null });
      toast.success("Ollama URL saved");
    } catch (cause) {
      setError(
        cause instanceof ConvexError && typeof cause.data === "string"
          ? cause.data
          : "Couldn't save the URL",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor="settings-ollama-url">Ollama URL</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="settings-ollama-url"
            type="url"
            inputMode="url"
            spellCheck={false}
            placeholder={placeholder}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "settings-ollama-url-error" : undefined}
            className="font-mono"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!dirty || saving}
          >
            {saving && <Spinner className="size-3.5" />}
            Save
          </Button>
        </div>
        {error ? (
          <p
            id="settings-ollama-url-error"
            className="text-destructive text-[12px]"
          >
            {error}
          </p>
        ) : (
          <FieldDescription>
            Leave empty to use the server default.
          </FieldDescription>
        )}
      </Field>
    </form>
  );
};

export const LocalModelsSection = () => {
  const { ollamaBaseUrl, isLoading: settingsLoading } = useAiSettings();
  const { data, isLoading, refresh } = useAvailableModels();
  const status = data?.ollama.status;
  const localModels =
    data?.models.filter((model) => model.provider === "ollama") ?? [];

  return (
    <div className="flex flex-col gap-6">
      {!settingsLoading && (
        <OllamaUrlForm
          key={ollamaBaseUrl ?? ""}
          current={ollamaBaseUrl}
          placeholder={data?.ollama.baseUrl ?? "http://localhost:11434"}
        />
      )}

      <section
        aria-labelledby="settings-ollama-models"
        className="flex flex-col gap-2"
      >
        <div className="flex items-center gap-2">
          <h3 id="settings-ollama-models" className="label-micro">
            Detected models
          </h3>
          {status && (
            <span className={cn("text-[11px]", STATUS[status].className)}>
              · {STATUS[status].label}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            onClick={() => void refresh()}
            disabled={isLoading}
            aria-label="Refresh local models"
          >
            {isLoading ? (
              <Spinner className="size-3.5" />
            ) : (
              <RefreshCwIcon className="size-3.5 stroke-[1.5]" />
            )}
          </Button>
        </div>
        {localModels.length > 0 ? (
          <ul className="divide-y rounded-md border">
            {localModels.map((model) => (
              <li
                key={model.ref}
                className="flex h-8 items-center px-3 font-mono text-[12px]"
              >
                {model.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-[13px]">
            {status === "running"
              ? "Ollama is running but has no models yet."
              : "No local models found."}
          </p>
        )}
      </section>

      <section
        aria-labelledby="settings-ollama-setup"
        className="flex flex-col gap-2"
      >
        <h3 id="settings-ollama-setup" className="label-micro">
          Set up
        </h3>
        <p className="text-muted-foreground text-[13px]">
          Install Ollama, then pull a coding model:
        </p>
        <CopyCommand command="ollama pull qwen2.5-coder:7b" />
        <p className="text-muted-foreground text-[13px]">
          Requests to Ollama come from the Flint server, so local models work
          when Flint runs on the same machine. If you expose Ollama to another
          origin, allow it first:
        </p>
        <CopyCommand command='OLLAMA_ORIGINS="*" ollama serve' />
      </section>
    </div>
  );
};
