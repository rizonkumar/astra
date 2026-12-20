import { RotateCwIcon, TerminalIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import { Section, SPLIT, SPLIT_PICTURE, SPLIT_TEXT } from "./section";
import { WindowFrame } from "./window-frame";

const TERMINAL: { prompt?: boolean; text: string; tone?: "muted" | "ok" }[] = [
  { prompt: true, text: "npm install" },
  { text: "added 214 packages in 9s", tone: "muted" },
  { prompt: true, text: "npm run dev" },
  { text: "VITE v7.1.4  ready in 412 ms", tone: "ok" },
  { text: "➜  Local:   http://localhost:5173/", tone: "muted" },
];

const COMMANDS = [
  { label: "Install", value: "npm install" },
  { label: "Dev", value: "npm run dev" },
];

const PreviewNotes = () => (
  <div className="flex flex-col gap-8">
    <div>
      <h3 className="text-[15px] font-semibold">Install and dev commands</h3>
      <p className="text-foreground/80 mt-1.5 text-sm leading-relaxed">
        Change the install and dev commands in the preview settings. Without
        them, Flint runs npm install and npm run dev.
      </p>
      <dl className="mt-5 overflow-hidden rounded-lg border">
        {COMMANDS.map(({ label, value }) => (
          <div
            key={label}
            className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0"
          >
            <dt className="label-micro">{label}</dt>
            <dd className="font-mono text-[12.5px]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
    <div>
      <h3 className="text-[15px] font-semibold">Browser support</h3>
      <p className="text-foreground/80 mt-1.5 text-sm leading-relaxed">
        WebContainers need a cross-origin isolated page. Safari support is
        limited, so use Chrome, Edge, Arc or Firefox for the preview.
      </p>
    </div>
  </div>
);

export const PreviewSection = () => (
  <Section
    id="workspace"
    index="04"
    name="Preview"
    readout="WebContainers · xterm.js"
    title="A live preview and a terminal, inside the tab"
  >
    <div className={SPLIT}>
      <div className={cn(SPLIT_TEXT, "gap-8")}>
        <p className="text-foreground/80 text-base leading-relaxed text-pretty">
          Each project boots in a WebContainer: Node runs in your browser, so
          installs and the dev server need nothing on your machine. Save a file
          and the preview reloads.
        </p>
        <PreviewNotes />
      </div>
      <WindowFrame
        label="The project running: a preview of the counter app above a terminal showing npm install and the Vite dev server"
        path="flint / brave-teal-otter / preview"
        className={cn(SPLIT_PICTURE, "h-[440px] sm:h-[500px]")}
      >
        <div className="bg-sidebar flex h-8 shrink-0 items-center gap-2 border-b px-3">
          <RotateCwIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
          <span className="bg-background text-muted-foreground flex h-5 flex-1 items-center rounded-sm border px-2 font-mono text-[10.5px]">
            localhost:5173
          </span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-[oklch(0.97_0.003_255)] text-[oklch(0.22_0.008_255)]">
          <p className="font-display text-3xl font-bold tracking-[-0.02em] tabular-nums">
            Count: 10
          </p>
          <div className="flex gap-2 text-[13px] font-medium">
            <span className="rounded-sm bg-[oklch(0.22_0.008_255)] px-3 py-1.5 text-[oklch(0.97_0.003_255)]">
              Add one
            </span>
            <span className="rounded-sm bg-[oklch(0.22_0.008_255)] px-3 py-1.5 text-[oklch(0.97_0.003_255)]">
              Reset
            </span>
          </div>
        </div>
        <div className="flex h-[44%] shrink-0 flex-col border-t">
          <div className="bg-sidebar flex h-8 shrink-0 items-center gap-2 border-b px-3">
            <TerminalIcon className="text-muted-foreground size-3.5 stroke-[1.5]" />
            <span className="keel-bottom flex h-full items-center">
              Terminal
            </span>
          </div>
          <div className="flex-1 overflow-hidden p-3 font-mono text-[11.5px] leading-[1.75]">
            {TERMINAL.map(({ prompt, text, tone }) => (
              <p
                key={text}
                className={
                  tone === "ok"
                    ? "text-success"
                    : tone === "muted"
                      ? "text-muted-foreground"
                      : undefined
                }
              >
                {prompt ? (
                  <span className="text-primary">~/project $ </span>
                ) : (
                  "  "
                )}
                {text}
              </p>
            ))}
          </div>
        </div>
      </WindowFrame>
    </div>
  </Section>
);
