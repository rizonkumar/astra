"use client";

import { RotateCwIcon } from "lucide-react";
import { useCallback, useState } from "react";

import {
  sleep,
  usePlayInView,
} from "@/features/marketing/lib/use-play-in-view";
import { cn } from "@/lib/utils";

import { Chapter, STAGE_WRAP } from "./section";
import { AppWindow } from "./stage/chrome";

type TermLine = { kind: "cmd" | "out" | "ok"; text: string };

const TERMINAL: TermLine[] = [
  { kind: "cmd", text: "npm install" },
  { kind: "out", text: "added 214 packages in 3s" },
  { kind: "cmd", text: "npm run dev" },
  { kind: "out", text: "VITE ready in 388 ms" },
  { kind: "ok", text: "➜  Local:   http://localhost:5173/" },
];

/** Chapter 3: the terminal and the live preview, both inside the browser tab. */
export const RuntimeChapter = () => {
  const [lines, setLines] = useState(TERMINAL.length);
  const [booted, setBooted] = useState(true);

  const script = useCallback(async (signal: AbortSignal) => {
    const wait = (ms: number) => sleep(ms, signal);
    setLines(0);
    setBooted(false);
    await wait(500);
    for (let i = 1; i <= TERMINAL.length; i++) {
      setLines(i);
      await wait(TERMINAL[i - 1].kind === "cmd" ? 650 : 420);
    }
    await wait(250);
    setBooted(true);
  }, []);

  const ref = usePlayInView<HTMLDivElement>(script, { threshold: 0.45 });

  return (
    <Chapter
      id="runtime"
      label="Preview"
      title="It runs where you're reading this."
      lede="Flint boots Node inside the tab with WebContainers. Install, start the dev server and click through the app without a machine of your own."
    >
      <div ref={ref} className={cn(STAGE_WRAP, "mk-lit")}>
        <AppWindow
          label="A terminal running npm install and npm run dev inside the browser, next to the live preview of the counter app showing 10."
          layout="editor"
          className="h-[640px] md:h-[560px]"
          meta={
            <span className="text-muted-foreground hidden font-mono text-[11px] sm:inline">
              node · in this tab
            </span>
          }
        >
          <div className="flex w-full flex-col-reverse md:flex-row">
            <div className="bg-sidebar flex h-[260px] shrink-0 flex-col border-t md:h-auto md:w-[42%] md:border-t-0 md:border-r">
              <div className="flex h-10 items-center gap-4 border-b px-4">
                <span className="label-micro text-foreground">Terminal</span>
                <span className="label-micro">Problems</span>
              </div>
              <div className="flex flex-col gap-2 p-5 font-mono text-[12.5px] leading-relaxed">
                {TERMINAL.map((line, index) => (
                  <p
                    key={line.text}
                    className={cn(
                      "whitespace-pre transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-out)",
                      index < lines
                        ? "translate-y-0 opacity-100"
                        : "translate-y-1 opacity-0",
                      line.kind === "out" && "text-muted-foreground",
                      line.kind === "ok" && "text-foreground",
                      line.kind === "cmd" && index > 0 && "mt-3",
                    )}
                  >
                    {line.kind === "cmd" ? (
                      <>
                        <span className="text-muted-foreground">
                          ~/flint ${" "}
                        </span>
                        {line.text}
                      </>
                    ) : (
                      line.text
                    )}
                  </p>
                ))}
                <span
                  className={cn(
                    "bg-foreground/80 mt-1 h-4 w-2",
                    lines === TERMINAL.length ? "mk-caret" : "opacity-0",
                  )}
                />
              </div>
            </div>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex h-10 shrink-0 items-center gap-3 border-b px-3">
                <RotateCwIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
                <span className="bg-sidebar text-muted-foreground flex h-6 flex-1 items-center rounded-sm px-3 font-mono text-[11px]">
                  localhost:5173
                </span>
              </div>
              <div className="relative flex-1 p-3">
                <div className="mk-paper relative flex h-full flex-col items-center justify-center gap-7 overflow-hidden rounded-md">
                  <div
                    className={cn(
                      "flex flex-col items-center gap-7 transition-[opacity,transform] duration-[600ms] ease-(--ease-out)",
                      booted
                        ? "scale-100 opacity-100"
                        : "scale-[0.97] opacity-0",
                    )}
                  >
                    <span className="font-mono text-[11px] tracking-[0.12em] uppercase opacity-55">
                      Counter
                    </span>
                    <span className="font-display text-[clamp(5rem,12vw,10rem)] leading-[0.8] font-semibold tracking-[-0.06em] tabular-nums">
                      10
                    </span>
                    <span className="flex gap-2.5">
                      <span className="mk-paper-solid flex h-10 items-center rounded-sm px-5 text-[14px] font-medium">
                        +1
                      </span>
                      <span className="mk-paper-outline flex h-10 items-center rounded-sm border px-5 text-[14px] font-medium">
                        Reset
                      </span>
                    </span>
                  </div>
                  <span
                    className={cn(
                      "absolute inset-0 flex items-center justify-center font-mono text-[12px] transition-opacity duration-(--duration-slow)",
                      booted ? "opacity-0" : "opacity-50",
                    )}
                  >
                    Waiting for the dev server…
                  </span>
                </div>
              </div>
            </div>
          </div>
        </AppWindow>
      </div>
    </Chapter>
  );
};
