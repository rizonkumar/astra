"use client";

import { CheckIcon } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import { THEMES, themesOfKind, type ThemeDefinition } from "@/lib/themes";
import { cn } from "@/lib/utils";

import { usePrefersDark } from "../hooks/use-prefers-dark";
import { resolveColorTheme, useAppearance } from "../store/use-appearance";
import { ThemePreview } from "./theme-preview";

const GROUPS = [
  { label: "Dark", themes: themesOfKind("dark") },
  { label: "Light", themes: themesOfKind("light") },
];

/** Cards in visual order, for arrow-key movement across both groups. */
const ORDER: ThemeDefinition[] = GROUPS.flatMap((group) => group.themes);

/**
 * The colour theme gallery. Hovering or arrowing onto a card previews it
 * across the app; click or Enter applies; Esc (handled by the settings
 * dialog) and leaving the gallery revert the preview.
 */
export const ThemeGallery = () => {
  const prefersDark = usePrefersDark();
  const active = useAppearance((state) =>
    resolveColorTheme(state, prefersDark),
  );
  const setColorTheme = useAppearance((state) => state.setColorTheme);
  const setPreviewTheme = useAppearance((state) => state.setPreviewTheme);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const focusable = THEMES.some((theme) => theme.id === active)
    ? active
    : ORDER[0].id;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    const current = ORDER.findIndex(
      (theme) => cards.current.get(theme.id) === document.activeElement,
    );
    if (step === undefined || current === -1) return;
    event.preventDefault();
    const next = ORDER[(current + step + ORDER.length) % ORDER.length];
    cards.current.get(next.id)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="@container flex flex-col gap-4 p-4"
      onKeyDown={onKeyDown}
      onMouseLeave={() => setPreviewTheme(null)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPreviewTheme(null);
        }
      }}
    >
      {GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-2">
          <h4 className="text-faint-foreground text-xs font-medium">
            {group.label}
          </h4>
          <div className="grid grid-cols-2 gap-2.5 @lg:grid-cols-3 @2xl:grid-cols-4">
            {group.themes.map((theme) => {
              const checked = theme.id === active;
              return (
                <button
                  key={theme.id}
                  ref={(element) => {
                    if (element) cards.current.set(theme.id, element);
                    else cards.current.delete(theme.id);
                  }}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={theme.id === focusable ? 0 : -1}
                  onMouseEnter={() => setPreviewTheme(theme.id)}
                  onFocus={(event) => {
                    // Keyboard focus previews; a click applies right after.
                    if (event.currentTarget.matches(":focus-visible")) {
                      setPreviewTheme(theme.id);
                    }
                  }}
                  onClick={() => setColorTheme(theme.id)}
                  className={cn(
                    "group/theme flex flex-col overflow-hidden rounded-lg border text-left transition-colors duration-(--duration-fast)",
                    checked
                      ? "border-foreground/50"
                      : "hover:border-foreground/25",
                  )}
                >
                  <ThemePreview theme={theme} />
                  <span
                    className={cn(
                      "flex h-8 items-center gap-1.5 border-t px-2.5 text-xs",
                      checked ? "bg-muted font-medium" : "bg-card",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {theme.name}
                    </span>
                    {checked && (
                      <CheckIcon
                        aria-hidden
                        className="size-3.5 shrink-0 stroke-[2]"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};
