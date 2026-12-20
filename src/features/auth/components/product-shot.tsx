import {
  CheckIcon,
  FileCodeIcon,
  FolderIcon,
  SparklesIcon,
} from "lucide-react";

import { LogoMark } from "@/components/brand/logo";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

type Token = { text: string; tone?: "kw" | "str" | "fn" | "muted" };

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

const GHOST = ["      Clicked {count} times", "    </button>", "  );", "};"];

const toneClass: Record<NonNullable<Token["tone"]>, string> = {
  kw: "text-muted-foreground",
  str: "text-warning/85",
  fn: "text-foreground font-medium",
  muted: "text-muted-foreground/70",
};

const TREE = [
  { name: "src", depth: 0, folder: true },
  { name: "app", depth: 1, folder: true },
  { name: "page.tsx", depth: 2 },
  { name: "counter.tsx", depth: 2, active: true },
  { name: "package.json", depth: 0 },
];

const CodeLine = ({
  n,
  children,
}: {
  n: number;
  children: React.ReactNode;
}) => (
  <div className="flex">
    <span className="text-muted-foreground/50 w-8 shrink-0 pr-3 text-right tabular-nums select-none">
      {n}
    </span>
    <span className="whitespace-pre">{children}</span>
  </div>
);

/** A static, non-interactive render of the IDE used as the landing product shot. */
export const ProductShot = ({ className }: { className?: string }) => (
  <div
    aria-hidden
    className={cn(
      "bg-background flex flex-col overflow-hidden rounded-lg border text-[12px] select-none",
      className,
    )}
  >
    <div className="bg-sidebar flex h-9 items-center gap-2 border-b px-3">
      <LogoMark className="size-3.5" />
      <span className="text-muted-foreground">vela</span>
      <span className="text-muted-foreground/50">/</span>
      <span className="font-medium">brave-teal-otter</span>
    </div>

    <div className="flex min-h-0 flex-1">
      <aside className="bg-sidebar hidden w-60 shrink-0 flex-col border-r sm:flex">
        <div className="flex h-8 items-center border-b px-3">
          <span className="label-micro text-ai">Agent</span>
          <span className="text-muted-foreground ml-auto font-mono text-[10.5px]">
            gemini-3.8-flash
          </span>
        </div>
        <div className="flex flex-col gap-3 p-3 leading-relaxed">
          <p className="bg-muted rounded-sm px-2.5 py-2">
            Add a counter button to the home page.
          </p>
          <div className="flex flex-col gap-2">
            <p>
              Created <code className="font-mono text-[11px]">counter.tsx</code>{" "}
              and rendered it from the page.
            </p>
            <ul className="text-muted-foreground flex flex-col gap-1 font-mono text-[10.5px]">
              <li className="flex items-center gap-1.5">
                <CheckIcon className="text-ai size-3" /> create_file counter.tsx
              </li>
              <li className="flex items-center gap-1.5">
                <CheckIcon className="text-ai size-3" /> update_file page.tsx
              </li>
            </ul>
          </div>
        </div>
      </aside>

      <nav className="hidden w-40 shrink-0 flex-col border-r py-1.5 md:flex">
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
      </nav>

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
              {line.map((token, i) => (
                <span
                  key={i}
                  className={token.tone ? toneClass[token.tone] : undefined}
                >
                  {token.text}
                </span>
              ))}
            </CodeLine>
          ))}
          {GHOST.map((text, index) => (
            <CodeLine key={text} n={CODE.length + index + 1}>
              <span className="text-ai/70">{text}</span>
              {index === 0 ? (
                <Kbd className="ml-3 h-4 align-middle text-[10px]">Tab</Kbd>
              ) : null}
            </CodeLine>
          ))}
        </div>
      </div>
    </div>

    <div className="bg-sidebar text-muted-foreground flex h-6 items-center gap-3 border-t px-3 font-mono text-[10.5px]">
      <span className="text-ai flex items-center gap-1">
        <SparklesIcon className="size-3 stroke-[1.5]" /> gemini-3.8-flash
      </span>
      <span>autocomplete on</span>
      <span className="ml-auto tabular-nums">Ln 8, Col 31</span>
    </div>
  </div>
);
