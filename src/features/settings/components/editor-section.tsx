"use client";

import { EditorPreferencesForm } from "@/features/workbench/components/editor-preferences";

import { SettingsGroup } from "./settings-row";

/** Editor preferences inside settings; the same form the status bar opens. */
export const EditorSection = () => (
  <SettingsGroup
    title="Text and display"
    description="Saved in this browser and applied live to every open editor."
  >
    <div className="px-4 py-3">
      <EditorPreferencesForm />
    </div>
  </SettingsGroup>
);
