import { FolderCodeIcon } from "lucide-react";
import type { IconType } from "react-icons";
import { SiExpress, SiHtml5, SiNextdotjs, SiReact } from "react-icons/si";

import { cn } from "@/lib/utils";

import { isTemplateId, type TemplateId } from "../catalog";

const MARKS: Record<TemplateId, IconType> = {
  "vite-react": SiReact,
  nextjs: SiNextdotjs,
  express: SiExpress,
  static: SiHtml5,
};

/** Short stack label for dense rows: "React", "Next.js"… */
export const STACK_LABEL: Record<TemplateId, string> = {
  "vite-react": "React",
  nextjs: "Next.js",
  express: "Express",
  static: "Static",
};

export const stackLabel = (template?: string) =>
  template && isTemplateId(template) ? STACK_LABEL[template] : null;

/** Monochrome stack glyph for a template (DESIGN.md §9: never brand colors). */
export const StackMark = ({
  template,
  className,
}: {
  template?: string;
  className?: string;
}) => {
  const Mark = template && isTemplateId(template) ? MARKS[template] : null;
  const classes = cn("text-muted-foreground size-4 shrink-0", className);
  return Mark ? (
    <Mark aria-hidden className={classes} />
  ) : (
    <FolderCodeIcon aria-hidden className={cn(classes, "stroke-[1.5]")} />
  );
};
