"use client";

import { toast } from "sonner";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import type { ModelPurpose } from "@/lib/ai/model-ref";

import { useAiSettings } from "../hooks/use-ai-settings";
import { ModelPicker } from "./model-picker";

export const ModelsSection = () => {
  const {
    chatModel,
    completionModel,
    autocompleteEnabled,
    setModel,
    setAutocompleteEnabled,
  } = useAiSettings();

  const change = (purpose: ModelPurpose) => (modelRef: string) =>
    setModel(purpose, modelRef).catch(() =>
      toast.error("Couldn't save the model"),
    );

  return (
    <div className="flex flex-col gap-6">
      <Field>
        <FieldTitle>Chat model</FieldTitle>
        <ModelPicker
          purpose="chat"
          value={chatModel}
          onChange={change("chat")}
        />
        <FieldDescription>
          Used by the agent and quick edit (⌘K in the editor).
        </FieldDescription>
      </Field>

      <Field>
        <FieldTitle>Autocomplete model</FieldTitle>
        <ModelPicker
          purpose="completion"
          value={completionModel}
          onChange={change("completion")}
          disabled={!autocompleteEnabled}
        />
        <FieldDescription>
          Inline ghost-text suggestions. Pick something fast.
        </FieldDescription>
      </Field>

      <Field orientation="horizontal" className="rounded-md border p-3">
        <FieldContent>
          <FieldLabel htmlFor="settings-autocomplete">
            Inline autocomplete
          </FieldLabel>
          <FieldDescription>
            Suggest code as you type. Tab to accept.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="settings-autocomplete"
          checked={autocompleteEnabled}
          onCheckedChange={(enabled) =>
            setAutocompleteEnabled(enabled).catch(() =>
              toast.error("Couldn't update autocomplete"),
            )
          }
        />
      </Field>
    </div>
  );
};
