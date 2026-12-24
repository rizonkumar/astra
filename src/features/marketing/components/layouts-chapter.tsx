"use client";

import { useState } from "react";

import {
  CHAT_MODEL_ID,
  COMPLETION_MODEL_ID,
} from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { Chapter, STAGE_WRAP } from "./section";
import {
  AgentWindow,
  finishedScene,
  type AgentScript,
} from "./stage/agent-window";
import type { Layout } from "./stage/chrome";
import { EditorWindow } from "./stage/editor-window";

const DARK_MODE: AgentScript = {
  label:
    "Flint's Agent layout after a finished task: a dark mode toggle planned in three steps, two files read and edited, and the diff waiting in Changes with Keep all and Discard.",
  model: CHAT_MODEL_ID,
  threadTitle: "Dark mode toggle",
  pastThreads: ["Counter starts at 10", "Fix hydration warning"],
  prompt: "Add a dark mode toggle to the header.",
  plan: [
    "Keep the theme in state",
    "Toggle a dark class on <html>",
    "Add the switch to the header",
  ],
  log: [
    { running: "Reading", done: "Read", target: "src/App.tsx" },
    { running: "Editing", done: "Edited", target: "src/App.tsx", stat: "+5" },
  ],
  reply: "Added a Dark switch to the header. It remembers your choice.",
  file: "src/App.tsx",
  stat: "+5",
  diff: [
    { kind: " ", n: 3, text: "export default function App() {" },
    {
      kind: "+",
      n: 4,
      text: '  const [dark, setDark] = useStored("dark", false);',
    },
    { kind: "+", n: 5, text: "  useEffect(() => {" },
    {
      kind: "+",
      n: 6,
      text: '    document.documentElement.classList.toggle("dark", dark);',
    },
    { kind: "+", n: 7, text: "  }, [dark]);" },
    { kind: " ", n: 8, text: "  return (" },
    { kind: " ", n: 9, text: "    <header>" },
    {
      kind: "+",
      n: 10,
      text: "      <Switch checked={dark} onChange={setDark} />",
    },
    { kind: " ", n: 11, text: "    </header>" },
  ],
};

const OPTIONS: { value: Layout; label: string }[] = [
  { value: "editor", label: "Editor" },
  { value: "agent", label: "Agent" },
];

/** Chapter 1: the same project in both layouts, switched by a real toggle. */
export const LayoutsChapter = () => {
  const [layout, setLayout] = useState<Layout>("editor");

  return (
    <Chapter
      id="layouts"
      label="Agent & Editor"
      title="Pair with it, or hand it the work."
      lede="Editor keeps your hands on the code, with suggestions as you type and ⌘K edits. Agent takes the whole task and leaves every change for your review."
      aside={
        <div
          role="group"
          aria-label="Layout"
          className="bg-card/50 flex h-11 w-fit items-center rounded-md border p-1 pointer-coarse:h-12.5"
        >
          {OPTIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={layout === value}
              onClick={() => setLayout(value)}
              className={cn(
                "h-full min-w-24 rounded-sm px-4 text-sm font-medium transition-colors duration-(--duration-fast) active:scale-[0.98]",
                layout === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <div
        className={cn(
          STAGE_WRAP,
          "mk-lit relative grid grid-cols-[minmax(0,1fr)]",
        )}
      >
        {OPTIONS.map(({ value }) => (
          <div
            key={value}
            aria-hidden={layout !== value}
            className={cn(
              "min-w-0 transition-[opacity,transform] duration-[420ms] ease-(--ease-out) [grid-area:1/1]",
              layout === value
                ? "translate-y-0 opacity-100"
                : "pointer-events-none translate-y-2 opacity-0",
            )}
          >
            {value === "editor" ? (
              <EditorWindow
                completionModel={COMPLETION_MODEL_ID}
                className="h-[440px] md:h-[600px]"
              />
            ) : (
              <AgentWindow
                script={DARK_MODE}
                scene={finishedScene(DARK_MODE)}
                className="h-[540px] md:h-[600px]"
              />
            )}
          </div>
        ))}
      </div>
    </Chapter>
  );
};
