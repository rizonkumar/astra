"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useCopy } from "@/hooks/use-copy";
import { cn } from "@/lib/utils";

import type { Formula } from "./mark-math";
import type { renderMath } from "./render-math";

let render: typeof renderMath | null = null;
let loading = false;
const listeners = new Set<() => void>();

const load = () => {
  if (render || loading) return;
  loading = true;
  import("./engine")
    .then(({ startMath }) => startMath())
    .then((ready) => {
      render = ready;
      listeners.forEach((listener) => listener());
    })
    // Sources stay; the next formula tries again.
    .catch(() => undefined)
    .finally(() => {
      loading = false;
    });
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Draws formulas, once what that takes has loaded. */
const useRender = () => {
  useEffect(load, []);
  return useSyncExternalStore(
    subscribe,
    () => render,
    () => null,
  );
};

/** Whether the element's content is wider than it. */
const useOverflows = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setOverflows(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, overflows };
};

const Source = ({
  children,
  display,
  broken,
}: {
  children: string;
  display: boolean;
  broken: boolean;
}) => (
  <code
    title={broken ? "This formula couldn't be shown" : undefined}
    className={cn(
      "font-mono text-[0.88em] wrap-anywhere",
      display && "block py-1 whitespace-pre-wrap",
      broken
        ? "rounded-sm bg-[color-mix(in_oklab,var(--muted)_70%,transparent)] px-[0.3em] py-px"
        : "text-muted-foreground",
      broken && display && "rounded-lg px-3 py-2",
    )}
  >
    {children}
  </code>
);

/** Formulas scroll sideways when wide, and never draw outside their box. */
const DisplayFormula = ({ html, source }: { html: string; source: string }) => {
  const { ref, overflows } = useOverflows();
  const { copied, copy } = useCopy();
  const attributes = { "data-math": source, "data-math-display": "" };
  return (
    <span {...attributes} className="group/math my-3 flex items-center gap-1">
      <span
        ref={ref}
        role={overflows ? "group" : undefined}
        aria-label={overflows ? "Wide formula, scrolls sideways" : undefined}
        tabIndex={overflows ? 0 : undefined}
        className="focus-visible:outline-ring min-w-0 flex-1 overflow-x-auto overflow-y-hidden rounded-sm py-1 [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 [&_.katex]:text-[1.12em] [&_.katex-display]:my-0"
        // KaTeX's own markup, made from escaped text (see render-math.ts).
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <button
        type="button"
        aria-label={copied ? "Copied" : "Copy formula"}
        title="Copy formula"
        onClick={() => void copy(source)}
        className="text-faint-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring flex size-6 shrink-0 items-center justify-center rounded-sm opacity-0 transition-opacity duration-(--duration-fast) group-hover/math:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 pointer-coarse:size-10 pointer-coarse:opacity-100"
      >
        {copied ? (
          <CheckIcon aria-hidden className="size-3.5" />
        ) : (
          <CopyIcon aria-hidden className="size-3.5" />
        )}
      </button>
    </span>
  );
};

/**
 * A formula from a reply or a document. Its source shows while it is written,
 * until the math library is there, and when it can't be drawn. Only spans:
 * it stands inside a paragraph.
 */
export const FormulaView = memo(
  ({ tex, display, pending, source }: Formula): ReactNode => {
    const draw = useRender();
    const html = draw && !pending ? draw(tex, display) : undefined;
    if (!html) {
      const broken = html === null && !pending && draw !== null;
      const view = (
        <Source display={display} broken={broken}>
          {broken ? source : tex}
        </Source>
      );
      return display ? <span className="my-3 block">{view}</span> : view;
    }
    if (display) return <DisplayFormula html={html} source={source} />;
    return (
      <span
        {...{ "data-math": source }}
        // The padding is room for what KaTeX draws past its own box, like a low
        // index or a brace; the margins give it back, so lines stay as high.
        className="relative -my-[0.5em] -mr-0.5 inline-flex max-w-full overflow-x-auto overflow-y-hidden py-[0.5em] pr-0.5 align-baseline [scrollbar-width:none] [&_.katex]:text-[1.08em]"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  },
);
FormulaView.displayName = "FormulaView";
