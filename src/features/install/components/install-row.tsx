"use client";

import { DownloadIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SettingsRow } from "@/features/settings/components/settings-row";

import { INSTALL_HINTS, installState } from "../lib/install-state";
import {
  canPromptInstall,
  promptInstall,
  subscribeInstall,
} from "../lib/store";

const readState = () =>
  installState({
    standalone: window.matchMedia("(display-mode: standalone)").matches,
    canPrompt: canPromptInstall(),
    userAgent: navigator.userAgent,
    touch: navigator.maxTouchPoints > 1,
  });

/** Settings → About: install Flint as an app. */
export const InstallRow = () => {
  const state = useSyncExternalStore(
    subscribeInstall,
    readState,
    () => "manual" as const,
  );
  const [asking, setAsking] = useState(false);

  const install = async () => {
    setAsking(true);
    try {
      await promptInstall();
    } catch {
      toast.error("Couldn't install. Try your browser's menu.");
    }
    setAsking(false);
  };

  return (
    <SettingsRow
      label="Install app"
      description={INSTALL_HINTS[state]}
      keywords="pwa desktop app window dock home screen download"
      inline
    >
      {(state === "prompt" || asking) && (
        <Button
          variant="outline"
          size="sm"
          disabled={asking}
          onClick={() => void install()}
          className="pointer-coarse:h-10"
        >
          {asking ? (
            <Spinner className="size-3.5" />
          ) : (
            <DownloadIcon className="size-4 stroke-[1.5]" />
          )}
          Install
        </Button>
      )}
    </SettingsRow>
  );
};
