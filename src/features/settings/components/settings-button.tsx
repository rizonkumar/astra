"use client";

import { SettingsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { useSettingsDialog } from "../store/use-settings-dialog";

/** Loaded after the page is interactive; it is only needed once opened. */
const SettingsDialog = dynamic(
  () => import("./settings-dialog").then((module) => module.SettingsDialog),
  { ssr: false },
);

/**
 * Several buttons can be mounted at once (dashboard header, IDE navbar). The
 * first one mounted hosts the dialog and the ⌘, shortcut so neither is duplicated.
 */
const hosts: symbol[] = [];
const hostListeners = new Set<() => void>();
const subscribeHosts = (listener: () => void) => {
  hostListeners.add(listener);
  return () => hostListeners.delete(listener);
};
const notifyHosts = () => hostListeners.forEach((listener) => listener());

const useIsDialogHost = (id: symbol) => {
  useEffect(() => {
    hosts.push(id);
    notifyHosts();
    return () => {
      hosts.splice(hosts.indexOf(id), 1);
      notifyHosts();
    };
  }, [id]);
  return useSyncExternalStore(
    subscribeHosts,
    () => hosts[0] === id,
    () => false,
  );
};

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

const useSettingsShortcut = (enabled: boolean) => {
  const open = useSettingsDialog((state) => state.open);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "," || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey || isEditableTarget(event.target))
        return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, open]);
};

/**
 * Hosts the dialog without a button, for layouts where no Settings button is
 * mounted (the agent view on phones keeps its sidebar in a closed sheet), so
 * `openSettings()` from the composer or a toast still opens it.
 */
export const SettingsDialogHost = () => {
  const [id] = useState(() => Symbol("settings-host"));
  const isHost = useIsDialogHost(id);
  useSettingsShortcut(isHost);
  return isHost ? <SettingsDialog /> : null;
};

export const SettingsButton = ({ className }: { className?: string }) => {
  const [id] = useState(() => Symbol("settings-button"));
  const isHost = useIsDialogHost(id);
  const open = useSettingsDialog((state) => state.open);
  useSettingsShortcut(isHost);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => open()}
            aria-label="Settings"
            aria-keyshortcuts="Meta+Comma"
            className={cn("pointer-coarse:size-10", className)}
          >
            <SettingsIcon className="size-4 stroke-[1.5]" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-2">
          Settings <Kbd>⌘,</Kbd>
        </TooltipContent>
      </Tooltip>
      {isHost && <SettingsDialog />}
    </>
  );
};
