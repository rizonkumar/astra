"use client";

import { toast } from "sonner";

import { Switch } from "@/components/ui/switch";
import type { ModelPurpose } from "@/lib/ai/model-ref";

import { useAiSettings, useAvailableModels } from "../hooks/use-ai-settings";
import { describeBackup } from "../lib/describe-backup";
import { describeHelperModel } from "../lib/describe-helper-model";
import { AiOffNotice } from "./ai-off-notice";
import { ModelPicker } from "./model-picker";
import { SettingsGroup, SettingsRow } from "./settings-row";

export const ModelsSection = () => {
  const {
    chatModel,
    completionModel,
    backupModel,
    helpersEnabled,
    helperModel,
    isLoading,
    autocompleteEnabled,
    setModel,
    setBackupModel,
    setHelpersEnabled,
    setHelperModel,
    setAutocompleteEnabled,
  } = useAiSettings();
  const { data: available } = useAvailableModels();
  const backupNote = describeBackup(backupModel, chatModel, available);
  const helperNote = describeHelperModel(helperModel, available);

  const change = (purpose: ModelPurpose) => (modelRef: string) =>
    setModel(purpose, modelRef).catch(() =>
      toast.error("Couldn't save the model. Try again."),
    );

  return (
    <div className="flex flex-col gap-6">
      <AiOffNotice />
      <SettingsGroup title="Agent">
        <SettingsRow
          wide
          label="Agent model"
          description="Used by the agent and quick edit (⌘K in the editor)."
        >
          <div className="w-full @md:w-64">
            <ModelPicker
              align="end"
              purpose="chat"
              value={chatModel}
              onChange={change("chat")}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          wide
          label="Backup model"
          description={
            <>
              Takes over when the agent model is down, rate limited or out of
              credit, and keeps the work done so far. Uses your own key for it.
              <span
                role="status"
                className="text-foreground block not-empty:mt-1"
              >
                {backupNote}
              </span>
            </>
          }
          keywords="fallback failover switch down rate limited out of credit"
        >
          <div className="w-full @md:w-64">
            <ModelPicker
              align="end"
              purpose="chat"
              name="Backup model"
              noneLabel="Off"
              value={backupModel ?? ""}
              onChange={(modelRef) =>
                void setBackupModel(modelRef || null).catch(() =>
                  toast.error("Couldn't save the backup model. Try again."),
                )
              }
              disabled={isLoading}
            />
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Helpers">
        <SettingsRow
          label="Use helpers"
          description="On big tasks the agent can hand parts to helpers. Each has a context of its own, so the thread's stays small. Never used with small local models."
          keywords="subagent sub-agent parallel delegate research"
          htmlFor="settings-helpers"
          inline
        >
          <Switch
            id="settings-helpers"
            checked={helpersEnabled}
            disabled={isLoading}
            onCheckedChange={(enabled) =>
              void setHelpersEnabled(enabled).catch(() =>
                toast.error("Couldn't update helpers. Try again."),
              )
            }
          />
        </SettingsRow>
        <SettingsRow
          wide
          label="Helper model"
          description={
            <>
              A cheaper model can save money on research. Uses your own key for
              it.
              <span
                role="status"
                className="text-foreground block not-empty:mt-1"
              >
                {helpersEnabled && helperNote}
              </span>
            </>
          }
          keywords="subagent sub-agent cheaper model"
        >
          <div className="w-full @md:w-64">
            <ModelPicker
              align="end"
              purpose="chat"
              name="Helper model"
              noneLabel="Same as the agent"
              value={helperModel ?? ""}
              onChange={(modelRef) =>
                void setHelperModel(modelRef || null).catch(() =>
                  toast.error("Couldn't save the helper model. Try again."),
                )
              }
              disabled={isLoading || !helpersEnabled}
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
                toast.error("Couldn't update autocomplete. Try again."),
              )
            }
          />
        </SettingsRow>
        <SettingsRow
          wide
          label="Autocomplete model"
          description="Ghost-text suggestions. Pick something fast."
        >
          <div className="w-full @md:w-64">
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
