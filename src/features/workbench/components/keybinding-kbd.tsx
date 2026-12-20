"use client";

import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { cn } from "@/lib/utils";

import { keybindingParts, type Keybinding } from "../keybindings";

/** A keybinding as key caps in platform order; hidden on touch-only devices. */
export const KeybindingKbd = ({
  binding,
  className,
}: {
  binding: Keybinding;
  className?: string;
}) => {
  const apple = useModifierKey() === "⌘";
  return (
    <KbdGroup className={cn("hidden pointer-fine:inline-flex", className)}>
      {keybindingParts(binding, apple).map((part) => (
        <Kbd key={part}>{part}</Kbd>
      ))}
    </KbdGroup>
  );
};
