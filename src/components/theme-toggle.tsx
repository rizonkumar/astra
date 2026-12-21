"use client";

import { MoonIcon, SunIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toggleColorScheme } from "@/features/settings/store/use-appearance";

interface ThemeToggleProps {
  className?: string;
}

/** Flips between the preferred dark and light themes. Icons swap via CSS so SSR markup is stable. */
export const ThemeToggle = ({ className }: ThemeToggleProps) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Toggle light and dark theme"
        className={className}
        onClick={toggleColorScheme}
      >
        <SunIcon className="hidden dark:block" />
        <MoonIcon className="block dark:hidden" />
      </Button>
    </TooltipTrigger>
    <TooltipContent>Toggle theme</TooltipContent>
  </Tooltip>
);
