"use client";

import { SettingsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { cn } from "@/lib/utils";

import { useSettingsDialog } from "../store/use-settings-dialog";

/** Loaded after the page is interactive; it is only needed once opened. */
const SettingsDialog = dynamic(
  () => import("./settings-dialog").then((module) => module.SettingsDialog),
  { ssr: false },
);

interface HostRegistry {
  hosts: symbol[];
  listeners: Set<() => void>;
}

/**
 * Several buttons can be mounted at once (dashboard header, IDE navbar). The
 * first one mounted hosts the dialog and the ⌘, shortcut so neither is duplicated.
 *
 * The list lives on globalThis so a Fast Refresh of this module doesn't start
 * a new, empty one while mounted buttons still sit in the old one (that left
 * no host, and Settings wouldn't open until a reload).
 */
const registry = ((
  globalThis as { __flintSettingsHosts?: HostRegistry }
).__flintSettingsHosts ??= { hosts: [], listeners: new Set() });
const { hosts, listeners: hostListeners } = registry;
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
      const index = hosts.indexOf(id);
      if (index !== -1) hosts.splice(index, 1);
      notifyHosts();
    };
  }, [id]);
  return useSyncExternalStore(
    subscribeHosts,
    () => hosts[0] === id,
    () => false,
  );
};

const useSettingsShortcut = (enabled: boolean) => {
  const open = useSettingsDialog((state) => state.open);
  useShortcuts([{ id: "workbench.settings", run: () => open() }], {
    enabled,
    inTextFields: "never",
  });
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
            className={cn("pointer-coarse:size-10", className)}
          >
            <SettingsIcon className="size-4 stroke-[1.5]" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-2">
          Settings <CommandKbd id="workbench.settings" />
        </TooltipContent>
      </Tooltip>
      {isHost && <SettingsDialog />}
    </>
  );
};
