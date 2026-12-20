import { BookOpenTextIcon, PlugIcon } from "lucide-react";
import type { ComponentType } from "react";
import { SiGithub, SiLinear } from "react-icons/si";

import { cn } from "@/lib/utils";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  github: SiGithub,
  linear: SiLinear,
  context7: BookOpenTextIcon,
};

/** A preset server's mark in the current text colour, else a plug. */
export const McpServerIcon = ({
  preset,
  className,
}: {
  preset?: string | null;
  className?: string;
}) => {
  const Icon = (preset && ICONS[preset]) || PlugIcon;
  return (
    <Icon
      aria-hidden
      className={cn("size-4 shrink-0 stroke-[1.5]", className)}
    />
  );
};
