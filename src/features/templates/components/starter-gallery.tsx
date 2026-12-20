"use client";

import { Fragment } from "react";
import { ArrowUpRightIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { TEMPLATE_CATALOG, type TemplateId } from "../catalog";
import { StackMark } from "./stack-mark";

/** The first lines of each starter's entry file, shown as the card's preview. */
const PREVIEW: Record<TemplateId, { file: string; lines: string[] }> = {
  "vite-react": {
    file: "src/App.tsx",
    lines: [
      "export const App = () => {",
      "  const [count, setCount] = useState(0);",
      '  return <main className="app">',
    ],
  },
  nextjs: {
    file: "app/page.jsx",
    lines: [
      "export default async function HomePage() {",
      '  return <main className="page">',
      "    <h1>Hello from Next.js</h1>",
    ],
  },
  express: {
    file: "server.js",
    lines: [
      "const app = express();",
      'app.get("/api/todos", (_req, res) => {',
      "  res.json(todos);",
    ],
  },
  static: {
    file: "index.html",
    lines: ["<body>", "  <main>", "    <h1>Hello, web</h1>"],
  },
};

/** "Vite · React 19 · TS", breaking only between parts, never inside one. */
const StackLine = ({ stack }: { stack: string }) =>
  stack.split(" · ").map((part, index) => (
    <Fragment key={part}>
      {index > 0 ? " · " : null}
      <span className="whitespace-nowrap">{part}</span>
    </Fragment>
  ));

interface StarterGalleryProps {
  onPick: (template: TemplateId) => void;
  className?: string;
}

/** One row of small starter tiles, for the dashboard's first screen. */
export const StarterStrip = ({ onPick, className }: StarterGalleryProps) => (
  <ul className={cn("grid grid-cols-2 gap-2 lg:grid-cols-4", className)}>
    {TEMPLATE_CATALOG.map((template) => (
      <li key={template.id} className="flex">
        <button
          type="button"
          onClick={() => onPick(template.id)}
          className="group/card bg-sidebar hover:bg-muted/70 focus-visible:outline-ring flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:py-3"
        >
          <StackMark
            template={template.id}
            className="text-foreground size-4"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] font-medium">
              {template.name}
            </span>
            {/* Never cut: a narrow tile wraps the stack between its parts. */}
            <span className="text-faint-foreground font-mono text-[10.5px] leading-snug">
              <StackLine stack={template.stack} />
            </span>
          </span>
          <ArrowUpRightIcon
            aria-hidden
            className="text-faint-foreground group-hover/card:text-foreground size-3.5 shrink-0 stroke-[1.5] transition-colors duration-(--duration-fast) max-sm:hidden"
          />
        </button>
      </li>
    ))}
  </ul>
);

/** Starter templates as cards with a peek at their entry file. */
export const StarterGallery = ({ onPick, className }: StarterGalleryProps) => (
  <ul
    className={cn(
      "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4",
      className,
    )}
  >
    {TEMPLATE_CATALOG.map((template) => {
      const preview = PREVIEW[template.id];
      return (
        <li key={template.id}>
          <button
            type="button"
            onClick={() => onPick(template.id)}
            className="group/card bg-card edge-paper hover:bg-muted/70 focus-visible:outline-ring flex w-full flex-col overflow-hidden rounded-lg text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <div
              aria-hidden
              className="bg-background/60 m-1 mb-0 flex flex-col gap-1 rounded-[7px] px-3 pt-2.5 pb-3 font-mono text-[10.5px] leading-[1.55]"
            >
              <span className="text-faint-foreground mb-0.5">
                {preview.file}
              </span>
              {preview.lines.map((line, index) => (
                <span
                  key={index}
                  className="text-muted-foreground truncate whitespace-pre"
                >
                  <span className="text-faint-foreground/70 mr-2.5 inline-block w-2 text-right tabular-nums">
                    {index + 1}
                  </span>
                  {line}
                </span>
              ))}
            </div>
            <div className="flex items-start gap-2.5 px-3 pt-3 pb-3.5">
              <StackMark
                template={template.id}
                className="text-foreground mt-0.5 size-4"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{template.name}</span>
                <span className="text-faint-foreground font-mono text-[11px] leading-snug">
                  <StackLine stack={template.stack} />
                </span>
              </div>
              <ArrowUpRightIcon
                aria-hidden
                className="text-faint-foreground group-hover/card:text-foreground size-4 shrink-0 stroke-[1.5] transition-colors duration-(--duration-fast)"
              />
            </div>
          </button>
        </li>
      );
    })}
  </ul>
);
