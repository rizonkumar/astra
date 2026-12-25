"use client";

import { Fragment } from "react";

import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  describeKeybinding,
  formatKeybinding,
  keybindingSteps,
  type Keybinding,
} from "@/features/keybindings/core";
import { useKeybinding } from "@/features/keybindings/store";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { cn } from "@/lib/utils";

/** A keybinding as key caps in platform order; hidden on touch-only devices. */
export const KeybindingKbd = ({
  binding,
  className,
}: {
  binding: Keybinding;
  className?: string;
}) => {
  const apple = useModifierKey() === "⌘";
  const steps = keybindingSteps(binding, apple);
  return (
    <KbdGroup className={cn("hidden pointer-fine:inline-flex", className)}>
      <span className="sr-only">{describeKeybinding(binding, apple)}</span>
      {steps.map((parts, step) => (
        <Fragment key={step}>
          {step > 0 && <span aria-hidden className="w-1" />}
          {parts.map((part, index) => (
            <Kbd key={`${step}-${index}`} aria-hidden>
              {part}
            </Kbd>
          ))}
        </Fragment>
      ))}
    </KbdGroup>
  );
};

/** The key caps of a registry command's binding in effect (custom or default). */
export const CommandKbd = ({
  id,
  className,
}: {
  id: string;
  className?: string;
}) => {
  const binding = useKeybinding(id);
  return binding ? (
    <KeybindingKbd binding={binding} className={className} />
  ) : null;
};

/** "⌘B" / "Ctrl+B" for a command's binding in effect, for tooltips; undefined when unbound. */
export const useShortcutText = (id: string) => {
  const apple = useModifierKey() === "⌘";
  const binding = useKeybinding(id);
  return binding ? formatKeybinding(binding, apple) : undefined;
};
