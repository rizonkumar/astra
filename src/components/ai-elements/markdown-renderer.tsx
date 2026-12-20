"use client";

import {
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { WrapTextIcon } from "lucide-react";
import { Streamdown, type Components } from "streamdown/core";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { CopyButton } from "./copy-button";

/** Flattens rendered markdown children back to their source text. */
const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textOf(node.props.children);
  }
  return "";
};

/** Fences whose language is plain text get no label. */
const UNLABELLED = new Set(["text", "plaintext", "txt", "plain"]);

/**
 * A fenced code block: a quiet surface, a language label only when the
 * fence names one, horizontal scroll with a fade at the clipped edge instead
 * of cutting long lines off, and Wrap / Copy on hover.
 */
const CodeBlock = ({ language, code }: { language?: string; code: string }) => {
  const [fade, setFade] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const label = language && !UNLABELLED.has(language) ? language : null;
  const preRef = useRef<HTMLPreElement>(null);
  const measure = useCallback(() => {
    const element = preRef.current;
    if (!element) return;
    setFade(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
    if (element.scrollWidth > element.clientWidth + 1) setOverflows(true);
  }, []);
  useEffect(() => {
    const element = preRef.current;
    if (!element) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [measure, wrap]);

  const tool =
    "bg-muted text-muted-foreground hover:text-foreground size-6 rounded-md pointer-coarse:size-10";

  return (
    <div className="group/code relative my-3 min-w-0 overflow-hidden rounded-lg bg-[color-mix(in_oklch,var(--muted)_45%,var(--background))] first:mt-0 last:mb-0">
      {label && (
        <div className="text-faint-foreground flex h-7 items-center px-3 font-mono text-[11px]">
          {label}
        </div>
      )}
      <div className="absolute top-1 right-1 z-10 flex gap-1 opacity-0 transition-opacity duration-(--duration-fast) group-focus-within/code:opacity-100 group-hover/code:opacity-100 pointer-coarse:opacity-100">
        {(overflows || wrap) && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={wrap ? "Scroll long lines" : "Wrap long lines"}
            title={wrap ? "Scroll long lines" : "Wrap long lines"}
            aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}
            className={cn(tool, wrap && "text-foreground")}
          >
            <WrapTextIcon />
          </Button>
        )}
        <CopyButton text={code} label="Copy code" className={tool} />
      </div>
      <pre
        ref={preRef}
        onScroll={measure}
        className={cn(
          "max-h-96 overflow-auto px-3 font-mono text-[12px] leading-relaxed",
          label ? "pb-2.5" : "py-2.5",
          wrap && "break-words whitespace-pre-wrap",
        )}
      >
        <code>{code}</code>
      </pre>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-0 right-0 bottom-0 w-8 bg-gradient-to-l from-[color-mix(in_oklch,var(--muted)_45%,var(--background))] to-transparent transition-opacity duration-(--duration-fast)",
          fade ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
};

const components: Components = {
  code: ({ className, children }) => (
    <CodeBlock
      language={/language-([\w+-]+)/.exec(className ?? "")?.[1]}
      code={textOf(children).replace(/\n$/, "")}
    />
  ),
  inlineCode: ({ children }) => (
    <code className="bg-muted/70 rounded-xs px-1 py-px font-mono text-[0.88em]">
      {children}
    </code>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-foreground decoration-muted-foreground/60 hover:decoration-foreground underline underline-offset-2"
    >
      {children}
    </a>
  ),
};

export interface MarkdownProps {
  children: string;
  streaming?: boolean;
  className?: string;
}

/**
 * Markdown for agent replies, tolerant of half-streamed input. Raw HTML is
 * escaped (`streamdown/core`), and every element is styled from our tokens.
 * Load it through `./markdown`, which keeps the parser out of the page bundle.
 */
export const MarkdownRenderer = memo(
  ({ children, streaming = false, className }: MarkdownProps) => (
    <Streamdown
      components={components}
      controls={false}
      linkSafety={{ enabled: false }}
      isAnimating={streaming}
      className={cn(
        "text-foreground min-w-0 text-[13px] leading-relaxed break-words",
        "[&_p]:my-2.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
        "[&_li::marker]:text-faint-foreground [&_li]:my-0.5 [&_li]:pl-0.5 [&_li>p]:my-0 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-[15px] [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-[14px] [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:font-semibold",
        "[&_blockquote]:border-border [&_blockquote]:text-muted-foreground [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3",
        "[&_hr]:border-border [&_hr]:my-4",
        "[&_td]:border-border [&_th]:border-border [&_th]:bg-muted [&_table]:my-3 [&_table]:w-full [&_table]:text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium",
        "[&_strong]:font-semibold",
        className,
      )}
    >
      {children}
    </Streamdown>
  ),
);
MarkdownRenderer.displayName = "MarkdownRenderer";
