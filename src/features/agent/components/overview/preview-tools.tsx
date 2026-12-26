"use client";

import { useState, type ComponentType } from "react";

import {
  ConsoleActions,
  ConsoleView,
} from "@/features/preview/components/console-view";
import {
  NetworkActions,
  NetworkView,
} from "@/features/preview/components/network-view";
import {
  StorageActions,
  StorageView,
} from "@/features/preview/components/storage-view";
import { useConsoleErrorCount } from "@/features/preview/store/use-console-store";
import { handleTablistKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

type Tool = "console" | "network" | "storage";

const Storage = () => <StorageView active besidePreview />;

const TOOLS: {
  id: Tool;
  label: string;
  View: ComponentType;
  Actions: ComponentType;
}[] = [
  {
    id: "console",
    label: "Console",
    View: ConsoleView,
    Actions: ConsoleActions,
  },
  {
    id: "network",
    label: "Network",
    View: NetworkView,
    Actions: NetworkActions,
  },
  {
    id: "storage",
    label: "Storage",
    View: Storage,
    Actions: StorageActions,
  },
];

/** Under the preview: what the running app logs, asks for and stores. */
export const PreviewTools = () => {
  const [tool, setTool] = useState<Tool>("console");
  const errors = useConsoleErrorCount();
  const { View, Actions } = TOOLS.find(({ id }) => id === tool)!;
  return (
    <section
      aria-label="Preview tools"
      className="@container/panel flex h-2/5 min-h-0 shrink-0 flex-col border-t"
    >
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b px-1 pointer-coarse:h-11">
        <div
          role="tablist"
          aria-label="Preview tools"
          onKeyDown={handleTablistKeyDown}
          className="flex shrink-0 gap-0.5"
        >
          {TOOLS.map(({ id, label }) => {
            const selected = tool === id;
            return (
              <button
                key={id}
                id={`preview-tool-${id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="preview-tool"
                tabIndex={selected ? 0 : -1}
                onClick={() => setTool(id)}
                className={cn(
                  "focus-visible:outline-ring flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 text-[12px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                  selected
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                )}
              >
                {label}
                {id === "console" && errors > 0 && (
                  <span
                    aria-label={`${errors} errors`}
                    className="bg-background text-muted-foreground rounded-full px-1.5 text-[10.5px] tabular-nums"
                  >
                    {errors}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 items-center gap-0.5">
          <Actions />
        </div>
      </div>
      <div
        id="preview-tool"
        role="tabpanel"
        aria-labelledby={`preview-tool-${tool}`}
        className="min-h-0 flex-1"
      >
        <View />
      </div>
    </section>
  );
};
