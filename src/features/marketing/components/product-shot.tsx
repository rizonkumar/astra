import { CheckIcon, FileCodeIcon, FolderIcon } from "lucide-react";

import { Kbd } from "@/components/ui/kbd";
import { CHAT_MODEL_ID } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { CodeLine, CodeTokens, type Token } from "./code";
import { ModelChip, WindowFrame } from "./window-frame";

const CODE: Token[][] = [
  [
    { text: "import", tone: "kw" },
    { text: " { useState } " },
    { text: "from", tone: "kw" },
    { text: ' "react"', tone: "str" },
    { text: ";" },
  ],
  [],
  [
    { text: "export", tone: "kw" },
    { text: " " },
    { text: "const", tone: "kw" },
    { text: " " },
    { text: "Counter", tone: "fn" },
    { text: " = () => {" },
  ],
  [
    { text: "  " },
    { text: "const", tone: "kw" },
    { text: " [count, setCount] = " },
    { text: "useState", tone: "fn" },
    { text: "(0);" },
  ],
  [],
  [{ text: "  " }, { text: "return", tone: "kw" }, { text: " (" }],
  [
    { text: "    <button onClick={() => " },
    { text: "setCount", tone: "fn" },
    { text: "(count + 1)}>" },
  ],
];

/** Tide ghost text: the inline suggestion. Each line fades in after the hero enters. */
const GHOST = ["      Clicked {count} times", "    </button>", "  );", "};"];

const TREE = [
  { name: "src", depth: 0, folder: true },
  { name: "app", depth: 1, folder: true },
  { name: "page.tsx", depth: 2 },
  { name: "counter.tsx", depth: 2, active: true },
  { name: "package.json", depth: 0 },
];

/** The hero's product shot: a static render of the IDE with an inline suggestion arriving. */
export const ProductShot = ({ className }: { className?: string }) => (
  <WindowFrame
    label="The Flint editor: agent chat, file tree and counter.tsx with an inline suggestion"
    path="flint / brave-teal-otter"
    className={className}
  >
    <div className="flex min-h-0 flex-1">
      <aside className="bg-sidebar hidden w-56 shrink-0 flex-col border-r sm:flex">
        <div className="flex h-8 items-center border-b px-3">
          <span className="label-micro text-ai">Agent</span>
          <span className="ml-auto">
            <ModelChip model={CHAT_MODEL_ID} />
          </span>
        </div>
        <div className="flex flex-col gap-3 p-3 leading-relaxed">
          <p className="bg-muted rounded-sm px-2.5 py-2">
            Add a counter button to the home page.
          </p>
          <div className="flex flex-col gap-2">
            <p className="text-ai">
              Created <code className="font-mono text-[11px]">counter.tsx</code>{" "}
              and rendered it from the page.
            </p>
            <ul className="text-muted-foreground flex flex-col gap-1 font-mono text-[10.5px]">
              <li className="flex items-center gap-1.5">
                <CheckIcon className="text-ai size-3" /> Created counter.tsx
              </li>
              <li className="flex items-center gap-1.5">
                <CheckIcon className="text-ai size-3" /> Edited page.tsx
              </li>
            </ul>
          </div>
        </div>
      </aside>

      <div className="hidden w-36 shrink-0 flex-col border-r py-1.5 xl:flex">
        {TREE.map((item) => (
          <div
            key={item.name}
            className={cn(
              "text-muted-foreground flex h-6 items-center gap-1.5 pr-2",
              item.active && "bg-muted text-foreground keel-left",
            )}
            style={{ paddingLeft: 10 + item.depth * 12 }}
          >
            {item.folder ? (
              <FolderIcon className="size-3.5 stroke-[1.5]" />
            ) : (
              <FileCodeIcon className="size-3.5 stroke-[1.5]" />
            )}
            {item.name}
          </div>
        ))}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="bg-sidebar flex h-8 items-stretch border-b">
          <span className="bg-background text-foreground keel-top flex items-center border-r px-3">
            counter.tsx
          </span>
          <span className="text-muted-foreground flex items-center border-r px-3">
            page.tsx
          </span>
        </div>
        <div className="flex-1 overflow-hidden py-2 font-mono text-[11.5px] leading-[1.7]">
          {CODE.map((line, index) => (
            <CodeLine key={index} n={index + 1}>
              <CodeTokens tokens={line} />
            </CodeLine>
          ))}
          {GHOST.map((text, index) => (
            <CodeLine
              key={text}
              n={CODE.length + index + 1}
              className="animate-ghost-in"
              style={{ animationDelay: `${900 + index * 140}ms` }}
            >
              <span className="text-ai/75">{text}</span>
              {index === 0 ? (
                <Kbd className="ml-3 h-4 align-middle text-[10px]">Tab</Kbd>
              ) : null}
            </CodeLine>
          ))}
        </div>
      </div>
    </div>

    <div className="bg-sidebar text-muted-foreground flex h-6 shrink-0 items-center gap-3 border-t px-3 font-mono text-[10.5px]">
      <ModelChip model={CHAT_MODEL_ID} />
      <span>autocomplete on</span>
      <span className="ml-auto tabular-nums">Ln 8, Col 31</span>
    </div>
  </WindowFrame>
);
