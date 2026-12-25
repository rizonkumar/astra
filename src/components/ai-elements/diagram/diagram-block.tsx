"use client";

import {
  CheckIcon,
  CodeXmlIcon,
  CopyIcon,
  Maximize2Icon,
  WorkflowIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCopy } from "@/hooks/use-copy";
import { useColorKey } from "@/lib/appearance/runtime";
import { useScrollEdges } from "@/hooks/use-scroll-edges";
import { cn } from "@/lib/utils";

import { CodeBlock, SURFACE } from "../code/code-block";
import { describeDiagram } from "./check";
import {
  drawDiagram,
  drawnBefore,
  type Drawing,
  type DrawResult,
} from "./draw";
import { inlineScale } from "./zoom";

// Without `ssr: false` it has no boundary of its own, and the whole reply
// would go back to plain text while the viewer loads.
const DiagramViewer = dynamic(
  () => import("./diagram-viewer").then((module) => module.DiagramViewer),
  { ssr: false },
);

const NOTES: Record<NonNullable<DrawResult["problem"]>, string> = {
  broken: "This diagram couldn't be drawn, so here is its source.",
  slow: "This diagram took too long to draw, so here is its source.",
  size: "This diagram is too big to draw, so here is its source.",
  outside:
    "This diagram uses pictures or styles that can load from other sites, so only its source is shown.",
};

const toolClass =
  "text-faint-foreground hover:text-foreground hover:bg-muted size-6 rounded-sm pointer-coarse:size-9";

/** Typing in a file with its preview open redraws after a pause. */
const REDRAW_DELAY_MS = 300;

/**
 * The diagram as an image, once it is drawn. When its text or the colours
 * change, the one from before stays until the new one is there.
 */
const useDrawing = (code: string, enabled: boolean): DrawResult | null => {
  const colorKey = useColorKey();
  const [last, setLast] = useState<DrawResult | null>(null);
  const lastCode = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const edited = lastCode.current !== null && lastCode.current !== code;
    const timer = window.setTimeout(
      () =>
        void drawDiagram(code, colorKey).then((result) => {
          if (!current) return;
          lastCode.current = code;
          setLast(result);
        }),
      edited ? REDRAW_DELAY_MS : 0,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [code, colorKey, enabled]);

  return enabled ? (drawnBefore(code, colorKey) ?? last) : null;
};

/** Diagram or source: two buttons, the one that shows is filled. */
const ViewSwitch = ({
  source,
  onChange,
}: {
  source: boolean;
  onChange: (source: boolean) => void;
}) => (
  <span
    role="group"
    aria-label="Show as"
    className="flex shrink-0 items-center gap-0.5"
  >
    {[
      { value: false, label: "Diagram", icon: <WorkflowIcon /> },
      { value: true, label: "Source", icon: <CodeXmlIcon /> },
    ].map(({ value, label, icon }) => (
      <Button
        key={label}
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        title={label}
        aria-pressed={source === value}
        onClick={() => onChange(value)}
        className={cn(
          toolClass,
          source === value && "bg-muted text-foreground",
        )}
      >
        {icon}
      </Button>
    ))}
  </span>
);

/** The space left and right of the diagram in its block. */
const SIDES = 24;

/** The diagram in the reply; a wide one scrolls sideways to stay readable. */
const Picture = ({
  drawing,
  name,
  description,
  onOpen,
}: {
  drawing: Drawing;
  name: string;
  description: string | null;
  onOpen: () => void;
}) => {
  const { ref: viewRef, fade } = useScrollEdges<HTMLDivElement>();
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const measure = () => setRoom(view.clientWidth - SIDES);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, [viewRef]);
  const scale = inlineScale(drawing, room);

  return (
    // The arrow keys scroll it while the button inside has the focus.
    <div
      ref={viewRef}
      {...fade}
      className="overflow-x-auto overscroll-x-contain"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name}. Open a larger view`}
        title="Open a larger view"
        className="focus-visible:outline-ring block w-max min-w-full cursor-zoom-in px-3 pt-1 pb-3 focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        {/* Made in this page: there is nothing for next/image to optimize. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={drawing.src}
          alt={description ?? name}
          draggable={false}
          className={cn(
            "mx-auto block max-w-none",
            drawing.gray && "grayscale",
          )}
          style={{
            width: drawing.width * scale,
            height: drawing.height * scale,
          }}
        />
      </button>
    </div>
  );
};

/**
 * A ```mermaid block: its source while it streams, then the diagram, with a
 * switch back to the source, copy, and a larger view.
 */
export const DiagramBlock = ({
  code,
  incomplete,
}: {
  code: string;
  incomplete: boolean;
}) => {
  const result = useDrawing(code, !incomplete && code.trim() !== "");
  const [source, setSource] = useState(false);
  const [open, setOpen] = useState(false);
  /** It was seen streaming: the source stays until the diagram is there. */
  const [streamed] = useState(incomplete);
  const { copied, copy } = useCopy();
  const { kind, title, description } = useMemo(
    () => describeDiagram(code),
    [code],
  );
  const name = title ? `${kind}: ${title}` : kind;

  // The two views are separate blocks: focus moves to the same switch in the
  // other one.
  const blockRef = useRef<HTMLDivElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    blockRef.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  }, [source]);
  const change = (next: boolean) => {
    if (next === source) return;
    switched.current = true;
    setSource(next);
  };

  const drawing = result?.drawing;
  if (!drawing || source) {
    if (!result && !incomplete && !streamed && code.trim()) {
      return (
        <div
          role="status"
          aria-label="Drawing the diagram"
          className="my-3 rounded-lg p-3"
          style={{ backgroundColor: SURFACE }}
        >
          <Skeleton className="h-40 w-full" />
        </div>
      );
    }
    return (
      <div ref={blockRef}>
        <CodeBlock
          code={code}
          language={null}
          languageName="mermaid"
          incomplete={incomplete}
          tools={drawing && <ViewSwitch source={source} onChange={change} />}
          note={result?.problem && NOTES[result.problem]}
        />
      </div>
    );
  }

  return (
    <div ref={blockRef}>
      <figure
        className="group/code my-3 min-w-0 overflow-hidden rounded-lg"
        style={{ backgroundColor: SURFACE }}
      >
        <figcaption className="text-faint-foreground flex h-8 min-w-0 items-center gap-0.5 pr-1 pl-3 text-[11px] pointer-coarse:h-11">
          <span className="min-w-0 flex-1 truncate" title={name}>
            {title ?? kind}
          </span>
          <ViewSwitch source={source} onChange={change} />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={copied ? "Copied" : "Copy source"}
            title="Copy source"
            onClick={() => void copy(code)}
            className={cn(toolClass, copied && "text-foreground")}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Larger view"
            title="Larger view"
            onClick={() => setOpen(true)}
            className={toolClass}
          >
            <Maximize2Icon />
          </Button>
        </figcaption>
        <Picture
          drawing={drawing}
          name={name}
          description={description}
          onOpen={() => setOpen(true)}
        />
      </figure>
      {open && (
        <DiagramViewer
          drawing={drawing}
          name={name}
          description={description}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
};
