"use client";

import { useEffect } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";

import { refreshAvailableModels } from "../hooks/use-ai-settings";
import {
  useSettingsDialog,
  type SettingsSection,
} from "../store/use-settings-dialog";
import { LocalModelsSection } from "./local-models-section";
import { ModelsSection } from "./models-section";
import { ProvidersSection } from "./providers-section";

const TITLE = "Settings";
const DESCRIPTION = "Choose models, connect providers and local Ollama.";

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  Component: () => React.ReactNode;
}> = [
  { id: "models", label: "Models", Component: ModelsSection },
  { id: "providers", label: "Providers & keys", Component: ProvidersSection },
  { id: "local", label: "Local models", Component: LocalModelsSection },
];

const SettingsBody = () => {
  const section = useSettingsDialog((state) => state.section);
  const setSection = useSettingsDialog((state) => state.setSection);

  return (
    <Tabs
      value={section}
      onValueChange={(value) => setSection(value as SettingsSection)}
      className="min-h-0 flex-1 gap-0"
    >
      <TabsList className="h-10 w-full shrink-0 justify-start gap-1 overflow-x-auto rounded-none border-b bg-transparent p-0 px-5">
        {SECTIONS.map(({ id, label }) => (
          <TabsTrigger
            key={id}
            value={id}
            className="text-muted-foreground hover:text-foreground data-[state=active]:text-foreground h-full flex-none rounded-none border-0 px-2.5 text-[13px] data-[state=active]:bg-transparent data-[state=active]:shadow-[inset_0_-2px_0_0_var(--primary)] dark:data-[state=active]:bg-transparent pointer-coarse:px-3"
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {SECTIONS.map(({ id, Component }) => (
        <TabsContent
          key={id}
          value={id}
          className="min-h-0 overflow-y-auto px-5 py-5"
        >
          <Component />
        </TabsContent>
      ))}
    </Tabs>
  );
};

/** Settings, controlled by `useSettingsDialog`. A dialog on desktop, a full-height drawer on mobile. */
export const SettingsDialog = () => {
  const isOpen = useSettingsDialog((state) => state.isOpen);
  const setOpen = useSettingsDialog((state) => state.setOpen);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (isOpen) void refreshAvailableModels();
  }, [isOpen]);

  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={setOpen}>
        <DrawerContent className="bg-card h-[96dvh] max-h-[96dvh]!">
          <DrawerHeader className="px-5 text-left">
            <DrawerTitle className="font-display text-lg">{TITLE}</DrawerTitle>
            <DrawerDescription>{DESCRIPTION}</DrawerDescription>
          </DrawerHeader>
          <SettingsBody />
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent className="flex h-[min(640px,85dvh)] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="font-display text-lg">{TITLE}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <SettingsBody />
      </DialogContent>
    </Dialog>
  );
};
