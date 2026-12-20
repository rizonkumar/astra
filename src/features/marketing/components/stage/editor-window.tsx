import {
  ChevronDownIcon,
  FileCodeIcon,
  FileIcon,
  FolderIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { AppWindow, ModelChip } from "./chrome";

type Tone = "kw" | "str" | "fn" | "tag" | undefined;

const TONE: Record<NonNullable<Tone>, string> = {
  kw: "text-muted-foreground",
  str: "text-foreground/60",
  fn: "text-foreground font-medium",
  tag: "text-foreground/80",
};

type Line = [string, Tone][];

const CODE: Line[] = [
  [
    ["import", "kw"],
    [" { useState } ", undefined],
    ["from", "kw"],
    [' "react"', "str"],
    [";", undefined],
  ],
  [],
  [
    ["export default function", "kw"],
    [" App", "fn"],
    ["() {", undefined],
  ],
  [
    ["  const", "kw"],
    [" [count, setCount] = ", undefined],
    ["useState", "fn"],
    ["(10);", undefined],
  ],
  [
    ["  const", "kw"],
    [" reset = ", undefined],
  ],
  [],
  [
    ["  return", "kw"],
    [" (", undefined],
  ],
  [["    <main>", "tag"]],
  [
    ["      <h1>", "tag"],
    ["{count}", undefined],
    ["</h1>", "tag"],
  ],
  [
    ["      <button", "tag"],
    [" onClick={() => ", undefined],
    ["setCount", "fn"],
    ["(count + 1)}>", undefined],
    ["+1", undefined],
    ["</button>", "tag"],
  ],
  [
    ["      <button", "tag"],
    [" onClick={reset}>", undefined],
    ["Reset", undefined],
    ["</button>", "tag"],
  ],
  [["    </main>", "tag"]],
  [["  );", undefined]],
  [["}", undefined]],
];

/** Line index (0-based) where the inline suggestion appears. */
const SUGGEST_AT = 4;
const SUGGESTION = "() => setCount(10);";

const TREE: {
  name: string;
  depth: number;
  folder?: boolean;
  active?: boolean;
}[] = [
  { name: "src", depth: 0, folder: true },
  { name: "App.tsx", depth: 1, active: true },
  { name: "main.tsx", depth: 1 },
  { name: "index.css", depth: 1 },
  { name: "public", depth: 0, folder: true },
  { name: "index.html", depth: 0 },
  { name: "package.json", depth: 0 },
  { name: "vite.config.ts", depth: 0 },
];

/** Flint's Editor layout: chat beside the file tree and the editor, with an inline suggestion waiting for Tab. */
export const EditorWindow = ({
  completionModel,
  className,
}: {
  completionModel: string;
  className?: string;
}) => (
  <AppWindow
    label="Flint's Editor layout: the agent chat, the file tree with App.tsx open, and an inline suggestion in teal waiting for Tab."
    layout="editor"
    className={className}
    meta={
      <ModelChip model={completionModel} className="hidden md:inline-flex" />
    }
  >
    <div className="bg-sidebar hidden w-[260px] shrink-0 flex-col border-r xl:flex">
      <div className="flex h-10 items-center px-4">
        <span className="label-micro">Chat</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-4 pt-2">
        <p className="bg-muted ml-auto max-w-[90%] rounded-lg px-3 py-2 leading-relaxed">
          Why does the count jump by two?
        </p>
        <p className="text-foreground/90 leading-relaxed">
          <span className="text-ai">StrictMode</span> runs effects twice in
          development. Move the increment into the click handler.
        </p>
        <p className="text-muted-foreground bg-muted/60 rounded-sm px-2 py-1.5 font-mono text-[11.5px] leading-relaxed">
          useEffect(() =&gt; setCount(…)) → onClick
        </p>
      </div>
      <div className="p-3">
        <div className="bg-card text-muted-foreground rounded-lg border px-3 py-2.5">
          Ask about this file…
        </div>
      </div>
    </div>

    <div className="hidden w-[200px] shrink-0 flex-col border-r md:flex">
      <div className="flex h-10 items-center px-4">
        <span className="label-micro">Files</span>
      </div>
      <ul className="flex flex-col py-1">
        {TREE.map(({ name, depth, folder, active }) => (
          <li
            key={name}
            style={{ paddingLeft: 14 + depth * 14 }}
            className={cn(
              "flex h-7 items-center gap-2",
              active
                ? "keel-left bg-muted/70 text-foreground"
                : "text-muted-foreground",
            )}
          >
            {folder ? (
              <>
                <ChevronDownIcon className="size-3 shrink-0 stroke-[1.5]" />
                <FolderIcon className="size-3.5 shrink-0 stroke-[1.5]" />
              </>
            ) : (
              <FileIcon className="ml-5 size-3.5 shrink-0 stroke-[1.5]" />
            )}
            <span className="truncate">{name}</span>
          </li>
        ))}
      </ul>
    </div>

    <div className="flex min-w-0 flex-1 flex-col">
      <div className="bg-sidebar/60 flex h-10 shrink-0 items-stretch border-b">
        <span className="keel-top bg-background flex items-center gap-2 border-r px-4">
          <FileCodeIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
          App.tsx
        </span>
        <span className="text-muted-foreground flex items-center gap-2 border-r px-4">
          index.css
        </span>
      </div>
      <div className="flex-1 overflow-hidden py-4 font-mono text-[11.5px] leading-[22px] md:text-[12.5px] md:leading-[24px]">
        {CODE.map((tokens, index) => (
          <div
            key={index}
            className={cn(
              "flex whitespace-pre",
              index === SUGGEST_AT && "bg-muted/40",
            )}
          >
            <span className="text-muted-foreground/50 w-9 shrink-0 pr-3 text-right tabular-nums md:w-12 md:pr-4">
              {index + 1}
            </span>
            <span className="min-w-0">
              {tokens.map(([text, tone], part) => (
                <span key={part} className={tone ? TONE[tone] : undefined}>
                  {text}
                </span>
              ))}
              {index === SUGGEST_AT ? (
                <>
                  <span className="bg-foreground inline-block h-[15px] w-px translate-y-[3px]" />
                  <span className="text-ai/70">{SUGGESTION}</span>
                  <span className="text-muted-foreground bg-muted ml-3 rounded-xs border px-1.5 py-px font-sans text-[10.5px]">
                    Tab
                  </span>
                </>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div className="bg-sidebar text-muted-foreground flex h-7 shrink-0 items-center gap-4 border-t px-4 font-mono text-[10.5px] whitespace-nowrap">
        <ModelChip model={completionModel} className="text-[10.5px]" />
        <span className="hidden sm:inline">autocomplete on</span>
        <span className="ml-auto hidden tabular-nums sm:inline">
          Ln 5, Col 17
        </span>
      </div>
    </div>
  </AppWindow>
);
