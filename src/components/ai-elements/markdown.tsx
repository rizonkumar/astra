"use client";

import { lazy, memo, Suspense } from "react";

import { cn } from "@/lib/utils";

import type { MarkdownProps } from "./markdown-renderer";

const MarkdownRenderer = lazy(() =>
  import("./markdown-renderer").then((module) => ({
    default: module.MarkdownRenderer,
  })),
);

/**
 * Agent-reply markdown. The parser (streamdown, micromark, rehype) loads on
 * the first reply rendered; until then the raw text is shown in its place.
 */
export const Markdown = memo((props: MarkdownProps) => (
  <Suspense
    fallback={
      <div
        className={cn(
          "text-foreground min-w-0 text-[13px] leading-relaxed break-words whitespace-pre-wrap",
          props.className,
        )}
      >
        {props.children}
      </div>
    }
  >
    <MarkdownRenderer {...props} />
  </Suspense>
));
Markdown.displayName = "Markdown";
