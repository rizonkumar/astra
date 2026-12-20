"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { isValidElement, memo, useState, type ReactNode } from "react";
import { Streamdown, type Components } from "streamdown/core";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Flattens rendered markdown children back to their source text. */
const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textOf(node.props.children);
  }
  return "";
};

export const CopyButton = ({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? "Copied" : label}
      className={className}
      onClick={() => void copy()}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  );
};

const CodeBlock = ({ language, code }: { language?: string; code: string }) => (
  <div className="border-border bg-background my-3 overflow-hidden rounded-sm border first:mt-0 last:mb-0">
    <div className="border-border flex h-7 items-center justify-between border-b pr-1 pl-2.5">
      <span className="label-micro">{language ?? "code"}</span>
      <CopyButton text={code} label="Copy code" />
    </div>
    <pre className="max-h-96 overflow-auto p-2.5 font-mono text-[12px] leading-relaxed">
      <code>{code}</code>
    </pre>
  </div>
);

const components: Components = {
  code: ({ className, children }) => (
    <CodeBlock
      language={/language-([\w+-]+)/.exec(className ?? "")?.[1]}
      code={textOf(children).replace(/\n$/, "")}
    />
  ),
  inlineCode: ({ children }) => (
    <code className="bg-muted rounded-xs px-1 py-px font-mono text-[0.88em]">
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

/**
 * Markdown for agent replies, tolerant of half-streamed input. Raw HTML is
 * escaped (`streamdown/core`), and every element is styled from our tokens.
 */
export const Markdown = memo(
  ({
    children,
    streaming = false,
    className,
  }: {
    children: string;
    streaming?: boolean;
    className?: string;
  }) => (
    <Streamdown
      components={components}
      controls={false}
      linkSafety={{ enabled: false }}
      isAnimating={streaming}
      className={cn(
        "text-foreground min-w-0 text-[13px] leading-relaxed break-words",
        "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
        "[&_li]:my-0.5 [&_li]:pl-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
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
Markdown.displayName = "Markdown";
