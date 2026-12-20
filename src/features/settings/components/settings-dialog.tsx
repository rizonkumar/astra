"use client";

import {
  BoxIcon,
  CircleUserIcon,
  CodeXmlIcon,
  KeyRoundIcon,
  SparklesIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { refreshAvailableModels } from "../hooks/use-ai-settings";
import {
  useSettingsDialog,
  type SettingsSection,
} from "../store/use-settings-dialog";
import { AccountSection } from "./account-section";
import { EditorSection } from "./editor-section";
import { LocalModelsSection } from "./local-models-section";
import { ModelsSection } from "./models-section";
import { ProvidersSection } from "./providers-section";

const DESCRIPTION = "Models, provider keys, local Ollama, editor and account.";

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: LucideIcon;
  Component: () => React.ReactNode;
}> = [
  {
    id: "models",
    label: "Models",
    description: "Which model the agent and autocomplete use.",
    icon: SparklesIcon,
    Component: ModelsSection,
  },
  {
    id: "providers",
    label: "Providers & keys",
    description: "Bring your own key for any hosted provider.",
    icon: KeyRoundIcon,
    Component: ProvidersSection,
  },
  {
    id: "local",
    label: "Local models",
    description: "Run models on your machine with Ollama.",
    icon: BoxIcon,
    Component: LocalModelsSection,
  },
  {
    id: "editor",
    label: "Editor",
    description: "Font, indentation and display.",
    icon: CodeXmlIcon,
    Component: EditorSection,
  },
  {
    id: "account",
    label: "Account",
    description: "Profile and appearance.",
    icon: CircleUserIcon,
    Component: AccountSection,
  },
];

const useSection = () => {
  const section = useSettingsDialog((state) => state.section);
  const setSection = useSettingsDialog((state) => state.setSection);
  const current = SECTIONS.find(({ id }) => id === section) ?? SECTIONS[0];
  return { current, setSection };
};

/** Desktop: a left rail of sections with the keel on the open one. */
const SectionNav = () => {
  const { current, setSection } = useSection();
  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-0.5">
      {SECTIONS.map(({ id, label, icon: Icon }) => {
        const active = id === current.id;
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => setSection(id)}
            className={cn(
              "focus-visible:outline-ring flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2",
              active
                ? "bg-muted text-foreground keel-left"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <Icon aria-hidden className="size-4 shrink-0 stroke-[1.5]" />
            {label}
          </button>
        );
      })}
    </nav>
  );
};

/** Mobile: the sections as a scrollable row of tabs under the title. */
const SectionTabs = () => {
  const { current, setSection } = useSection();
  return (
    <nav
      aria-label="Settings sections"
      className="flex shrink-0 gap-1 overflow-x-auto border-b px-4 pb-2 [scrollbar-width:none]"
    >
      {SECTIONS.map(({ id, label, icon: Icon }) => {
        const active = id === current.id;
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => setSection(id)}
            className={cn(
              "focus-visible:outline-ring flex h-10 shrink-0 items-center gap-1.5 rounded-sm px-3 text-[13px] whitespace-nowrap focus-visible:outline-2",
              active
                ? "bg-muted text-foreground keel-bottom"
                : "text-muted-foreground",
            )}
          >
            <Icon aria-hidden className="size-4 stroke-[1.5]" />
            {label}
          </button>
        );
      })}
    </nav>
  );
};

const SectionBody = () => {
  const { current } = useSection();
  const { Component } = current;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden shrink-0 flex-col gap-1 px-8 pt-7 pb-5 md:flex">
        <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">
          {current.label}
        </h2>
        <p className="text-muted-foreground text-[13px]">
          {current.description}
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-8 md:px-8 md:pt-0">
        <Component />
      </div>
    </div>
  );
};

/** Settings, controlled by `useSettingsDialog`. A two-pane dialog on desktop, a full-height drawer on mobile. */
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
        <DrawerContent className="bg-sidebar h-[96dvh] max-h-[96dvh]!">
          <DrawerHeader className="px-5 pb-3 text-left">
            <DrawerTitle className="font-display text-lg">Settings</DrawerTitle>
            <DrawerDescription>{DESCRIPTION}</DrawerDescription>
          </DrawerHeader>
          <SectionTabs />
          <SectionBody />
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent className="bg-background flex h-[min(600px,85dvh)] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <aside className="bg-sidebar flex w-56 shrink-0 flex-col gap-4 border-r p-3">
          <div className="flex flex-col gap-0.5 px-2.5 pt-2">
            <DialogTitle className="font-display text-base">
              Settings
            </DialogTitle>
            <DialogDescription className="sr-only">
              {DESCRIPTION}
            </DialogDescription>
          </div>
          <SectionNav />
        </aside>
        <SectionBody />
      </DialogContent>
    </Dialog>
  );
};
