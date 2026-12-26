"use client";

import { isValidElement, memo, useMemo, type ReactNode } from "react";
import {
  Streamdown,
  useIsCodeFenceIncomplete,
  type Components,
  type ExtraProps,
} from "streamdown/core";

import { useScrollEdges } from "@/hooks/use-scroll-edges";
import { cn } from "@/lib/utils";

import { CodeBlock } from "./code/code-block";
import {
  detectLanguage,
  hoistFencePaths,
  parseFence,
  pathFromFirstLine,
} from "./code/fence";
import { InlineCode } from "./code/inline-code";
import { DiagramBlock } from "./diagram/diagram-block";
import { FormulaView } from "./math/formula";
import { markMath, readFormula } from "./math/mark-math";

/** Flattens rendered markdown children back to their source text. */
const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textOf(node.props.children);
  }
  return "";
};

/** "language-tsx" → "tsx"; the whole word, so "language-src/app/page.tsx" keeps its path. */
const fenceWord = (className: string | undefined) =>
  /(?:^|\s)language-(\S+)/.exec(className ?? "")?.[1] ?? null;

/** A fenced code block, with its fence's language and path. */
const FencedCode = ({
  className,
  children,
  node,
}: {
  className?: string;
  children?: ReactNode;
  node?: ExtraProps["node"];
}) => {
  const incomplete = useIsCodeFenceIncomplete();
  const code = textOf(children).replace(/\n$/, "");
  const meta = node?.properties?.metastring;
  const fence = parseFence(
    fenceWord(className),
    typeof meta === "string" ? meta : null,
  );
  if (fence.languageName?.toLowerCase() === "mermaid") {
    return <DiagramBlock code={code} incomplete={incomplete} />;
  }
  if (fence.languageName === "math" && code.trim()) {
    return (
      <FormulaView
        tex={code.trim()}
        display
        pending={incomplete}
        source={`$$\n${code}\n$$`}
      />
    );
  }
  const path = fence.path ?? pathFromFirstLine(code);
  const language =
    fence.language ?? detectLanguage({ fence: fence.languageName, path, code });
  return (
    <CodeBlock
      code={code}
      language={language}
      languageName={fence.languageName}
      path={path}
      incomplete={incomplete}
    />
  );
};

/** Module-level so Streamdown's memo comparator sees a stable reference. */
const LINK_SAFETY = { enabled: false } as const;
/** Formulas are found before (`markMath`): a `$$` that is left is text. */
const COMPLETE = { katex: false } as const;
/** No more is coming: a `*` or `_` that is still open is just text. */
const COMPLETE_SETTLED = {
  ...COMPLETE,
  bold: false,
  boldItalic: false,
  italic: false,
  strikethrough: false,
} as const;

/** Scrolls sideways when it is too wide, also with the arrow keys. */
const Table = ({ children }: { children?: ReactNode }) => {
  const { ref, overflows, fade } = useScrollEdges<HTMLDivElement>();
  return (
    <div
      ref={ref}
      {...fade}
      role={overflows ? "group" : undefined}
      aria-label={overflows ? "Wide table, scrolls sideways" : undefined}
      tabIndex={overflows ? 0 : undefined}
      className="focus-visible:outline-ring my-3 overflow-x-auto [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 [&>table]:my-0"
    >
      <table>{children}</table>
    </div>
  );
};

/**
 * A short value stays on one line, and a long text gets a width to be read
 * at: else a wide table squeezes it to one word a line.
 */
const cellWidth = (children: ReactNode) => {
  const { length } = textOf(children);
  if (length <= 16) return "whitespace-nowrap";
  return length > 40 ? "min-w-56" : "min-w-28";
};

export const markdownComponents: Components = {
  code: FencedCode,
  inlineCode: ({ children }) => {
    const text = textOf(children);
    const formula = readFormula(text);
    if (formula) return <FormulaView {...formula} />;
    return <InlineCode text={text}>{children}</InlineCode>;
  },
  // Streamdown's own frames a table for its copy buttons, which are off here.
  table: ({ children }) => <Table>{children}</Table>,
  td: ({ children, style, colSpan, rowSpan }) => (
    <td
      style={style}
      colSpan={colSpan}
      rowSpan={rowSpan}
      className={cellWidth(children)}
    >
      {children}
    </td>
  ),
  // The box of a task list. It can't be ticked here, only read.
  input: ({ checked }) => (
    <input
      type="checkbox"
      checked={checked === true}
      disabled
      readOnly
      aria-label={checked === true ? "Done" : "To do"}
    />
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      title={href}
      className="text-foreground decoration-muted-foreground/60 hover:decoration-foreground underline underline-offset-2"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ),
};

/** Pictures as their description: loading one tells its server who reads. */
const componentsWithoutImages: Components = {
  ...markdownComponents,
  img: ({ alt }) => <span>{alt ? `(Image: ${alt})` : "(Image)"}</span>,
};

/** Every element, from our tokens. */
export const markdownStyles = cn(
  "text-foreground min-w-0 text-[13px] leading-relaxed break-words",
  "[&_p]:my-2.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
  "[&_li::marker]:text-faint-foreground [&_li]:my-0.5 [&_li]:pl-0.5 [&_li>p]:my-0 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
  "[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-[15px] [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-[14px] [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:font-semibold",
  "[&_blockquote]:border-border [&_blockquote]:text-muted-foreground [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-3",
  "[&_hr]:border-border [&_hr]:my-4",
  "[&_td]:border-border [&_th]:border-border [&_th]:bg-muted [&_table]:my-3 [&_table]:w-full [&_table]:text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_td_code]:whitespace-nowrap [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium",
  "[&_strong]:font-semibold",
);

export interface MarkdownProps {
  children: string;
  streaming?: boolean;
  /** False on public pages, where nothing may load from another site. */
  images?: boolean;
  className?: string;
}

/**
 * Markdown for agent replies, tolerant of half-streamed input. Raw HTML is
 * escaped (`streamdown/core`), and every element is styled from our tokens.
 * Load it through `./markdown`, which keeps the parser out of the page bundle.
 */
export const MarkdownRenderer = memo(
  ({
    children,
    streaming = false,
    images = true,
    className,
  }: MarkdownProps) => {
    const source = useMemo(
      () => markMath(hoistFencePaths(children), { streaming }),
      [children, streaming],
    );
    return (
      <Streamdown
        components={images ? markdownComponents : componentsWithoutImages}
        controls={false}
        linkSafety={LINK_SAFETY}
        remend={streaming ? COMPLETE : COMPLETE_SETTLED}
        isAnimating={streaming}
        className={cn(
          markdownStyles,
          // Each block sits in its own wrapper: only the reply's first and
          // last code block lose their outer margin.
          "[&>:first-child>figure:first-child]:mt-0 [&>:last-child>figure:last-child]:mb-0",
          className,
        )}
      >
        {source}
      </Streamdown>
    );
  },
);
MarkdownRenderer.displayName = "MarkdownRenderer";
