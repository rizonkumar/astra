"use client";

import { CodeIcon, PlayIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { handleTablistKeyDown } from "@/lib/tablist";
import { useWorkspaceStore, type MainView } from "./use-workspace-store";

const VIEWS: { value: MainView; label: string; icon: typeof CodeIcon }[] = [
  { value: "code", label: "Code", icon: CodeIcon },
  { value: "preview", label: "Preview", icon: PlayIcon },
];

/** Code / Preview toggle: a segmented control; the active view is a raised pill. */
export const MainViewSwitch = () => {
  const mainView = useWorkspaceStore((store) => store.mainView);
  const setMainView = useWorkspaceStore((store) => store.setMainView);

  return (
    <div
      role="tablist"
      aria-label="Main view"
      onKeyDown={handleTablistKeyDown}
      className="bg-muted/70 inline-flex h-6 shrink-0 items-stretch self-center rounded-md p-0.5"
    >
      {VIEWS.map(({ value, label, icon: Icon }) => {
        const isActive = mainView === value;
        return (
          <button
            key={value}
            type="button"
            id={`workspace-tab-${value}`}
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            aria-controls={`workspace-${value}`}
            aria-label={label}
            title={label}
            onClick={() => setMainView(value)}
            className={cn(
              "focus-visible:outline-ring flex items-center gap-1.5 rounded-sm px-1.5 text-[12px] transition-colors duration-(--duration-fast) outline-none focus-visible:outline-2 focus-visible:outline-offset-1 @[34rem]/main:px-2",
              isActive
                ? "bg-background text-foreground dark:bg-foreground/10 shadow-[0_1px_2px_oklch(0_0_0/0.25)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5 stroke-[1.5]" />
            {/* Icons only while the editor column is narrow. */}
            <span className="hidden @[34rem]/main:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
};
