"use client";

import { CodeIcon, PlayIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { useWorkspaceStore, type MainView } from "./use-workspace-store";

const VIEWS: { value: MainView; label: string; icon: typeof CodeIcon }[] = [
  { value: "code", label: "Code", icon: CodeIcon },
  { value: "preview", label: "Preview", icon: PlayIcon },
];

/** Code / Preview toggle; the active view carries the bottom keel. */
export const MainViewSwitch = () => {
  const mainView = useWorkspaceStore((store) => store.mainView);
  const setMainView = useWorkspaceStore((store) => store.setMainView);

  return (
    <div
      role="tablist"
      aria-label="Main view"
      className="flex h-full items-stretch"
    >
      {VIEWS.map(({ value, label, icon: Icon }) => {
        const isActive = mainView === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`workspace-${value}`}
            onClick={() => setMainView(value)}
            className={cn(
              "text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-3 text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
              isActive && "text-foreground keel-bottom",
            )}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
};
