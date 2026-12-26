"use client";

import { CheckIcon } from "lucide-react";
import { useState } from "react";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMediaQuery } from "@/hooks/use-media-query";
import { themesOfKind, type ThemeDefinition } from "@/lib/themes";

import { usePrefersDark } from "../hooks/use-prefers-dark";
import {
  resolveColorTheme,
  useAppearance,
  useThemePicker,
} from "../store/use-appearance";

const GROUPS = [
  { label: "Dark themes", themes: themesOfKind("dark") },
  { label: "Light themes", themes: themesOfKind("light") },
];

/** Canvas, primary and keyword colour: enough to tell themes apart in a list. */
const Swatch = ({ theme }: { theme: ThemeDefinition }) => (
  <span
    aria-hidden
    className="flex h-4 w-7 shrink-0 overflow-hidden rounded-xs border"
    style={{ backgroundColor: theme.ui.background }}
  >
    <span className="w-2" style={{ backgroundColor: theme.ui.sidebar }} />
    <span className="m-auto flex gap-0.5">
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: theme.syntax.keyword }}
      />
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: theme.syntax.string }}
      />
    </span>
  </span>
);

const PickerContent = ({ onDone }: { onDone: () => void }) => {
  const prefersDark = usePrefersDark();
  const saved = useAppearance((state) => resolveColorTheme(state, prefersDark));
  const setColorTheme = useAppearance((state) => state.setColorTheme);
  const setPreviewTheme = useAppearance((state) => state.setPreviewTheme);
  const touch = useMediaQuery("(pointer: coarse)");
  const [highlighted, setHighlighted] = useState(saved);

  return (
    <Command
      loop
      value={highlighted}
      onValueChange={(value) => {
        setHighlighted(value);
        // Arrowing through the list previews each theme across the app.
        setPreviewTheme(value === saved ? null : value);
      }}
      className="rounded-none bg-transparent **:data-[slot=command-input-wrapper]:h-11 [&_[cmdk-group]]:px-1.5 [&_[cmdk-input]]:h-11 [&_[cmdk-item]]:h-9 [&_[cmdk-item]]:px-2 pointer-coarse:[&_[cmdk-item]]:h-11 [&_[cmdk-list]]:max-h-[min(26rem,60dvh)]"
    >
      <CommandInput
        autoFocus
        placeholder={
          touch
            ? "Select a colour theme"
            : "Select a colour theme (↑↓ to preview)"
        }
        aria-label="Colour theme"
      />
      <CommandList>
        <CommandEmpty>No matching themes.</CommandEmpty>
        {GROUPS.map((group) => (
          <CommandGroup key={group.label} heading={group.label}>
            {group.themes.map((theme) => (
              <CommandItem
                key={theme.id}
                value={theme.id}
                keywords={[theme.name, theme.kind]}
                onSelect={() => {
                  setColorTheme(theme.id);
                  onDone();
                }}
              >
                <Swatch theme={theme} />
                <span className="truncate">{theme.name}</span>
                {theme.id === saved && (
                  <CheckIcon
                    aria-label="Current theme"
                    className="text-muted-foreground ml-auto size-4"
                  />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
};

/**
 * "Preferences: Colour theme" (⌘K ⌘T in the IDE, or from a command palette):
 * a quick pick like VS Code's. Arrowing previews live, Enter applies, Esc or
 * clicking away reverts.
 */
export const ThemeQuickPick = () => {
  const open = useThemePicker((state) => state.open);
  const setOpen = useThemePicker((state) => state.setOpen);

  const close = () => {
    useAppearance.getState().setPreviewTheme(null);
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 max-sm:top-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-t-none max-sm:border-x-0 max-sm:border-t-0 sm:max-w-xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Colour theme</DialogTitle>
          <DialogDescription>
            Arrow through the themes to preview them; Enter applies.
          </DialogDescription>
        </DialogHeader>
        {open && <PickerContent onDone={close} />}
      </DialogContent>
    </Dialog>
  );
};
