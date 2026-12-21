"use client";

import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import type { ModelPurpose } from "@/lib/ai/model-ref";

import { useAiSettings } from "../hooks/use-ai-settings";
import { AiOffNotice } from "./ai-off-notice";
import { ModelPicker } from "./model-picker";
import { SettingsGroup, SettingsRow } from "./settings-row";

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
      <AiOffNotice />
      <SettingsGroup title="Agent">
        <SettingsRow
          label="Chat model"
          description="Used by the agent and quick edit (⌘K in the editor)."
        >
          <div className="w-full sm:w-64">
            <ModelPicker
              align="end"
              purpose="chat"
              value={chatModel}
              onChange={change("chat")}
            />
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Autocomplete">
        <SettingsRow
          label="Inline autocomplete"
          description="Suggest code as you type. Tab to accept."
          htmlFor="settings-autocomplete"
          inline
        >
          <Switch
            id="settings-autocomplete"
            checked={autocompleteEnabled}
            onCheckedChange={(enabled) =>
              setAutocompleteEnabled(enabled).catch(() =>
                toast.error("Couldn't update autocomplete"),
              )
            }
          />
        </SettingsRow>
        <SettingsRow
          label="Autocomplete model"
          description="Ghost-text suggestions. Pick something fast."
        >
          <div className="w-full sm:w-64">
            <ModelPicker
              align="end"
              purpose="completion"
              value={completionModel}
              onChange={change("completion")}
              disabled={!autocompleteEnabled}
            />
          </div>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
};
