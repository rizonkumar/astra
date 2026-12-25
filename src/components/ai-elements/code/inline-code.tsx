"use client";

import type { ReactNode } from "react";

import { useCodeActions } from "./code-actions";
import { inlineFilePath } from "./fence";

const CODE =
  "rounded-sm bg-[color-mix(in_oklab,var(--muted)_70%,transparent)] px-[0.3em] py-px font-mono text-[0.88em] [overflow-wrap:anywhere]";

/**
 * Inline code. When it names a file that exists in the project
 * ("src/app/page.tsx"), it is a link that opens the file.
 */
export const InlineCode = ({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) => {
  const actions = useCodeActions();
  const path = actions ? inlineFilePath(text) : null;
  const file = path && actions ? actions.resolveFile(path) : null;

  if (!path || !file || !actions)
    return <code className={CODE}>{children}</code>;
  return (
    <button
      type="button"
      onClick={() => actions.openFile(file)}
      title={`Open ${file}`}
      className="group/file focus-visible:ring-ring inline rounded-sm p-0 text-left align-baseline outline-none focus-visible:ring-2"
    >
      <code
        className={`${CODE} text-foreground decoration-muted-foreground/50 group-hover/file:decoration-foreground group-hover/file:bg-muted underline decoration-dotted underline-offset-[3px]`}
      >
        {children}
      </code>
    </button>
  );
};
