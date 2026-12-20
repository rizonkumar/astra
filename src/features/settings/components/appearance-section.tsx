"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { SettingsGroup, SettingsRow } from "./settings-row";

const subscribeNoop = () => () => {};

const THEMES = [
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "light", label: "Light", icon: SunIcon },
  { value: "system", label: "System", icon: MonitorIcon },
] as const;

const subscribeMotion = (listener: () => void) => {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

export const AppearanceSection = () => {
  const { theme, setTheme } = useTheme();
  // next-themes only knows the stored theme after hydration.
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const reducedMotion = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title="Theme">
        <SettingsRow
          label="Color theme"
          description="Dark is Flint's home; light keeps the same roles on paper."
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Color theme"
            value={mounted ? (theme ?? "dark") : undefined}
            onValueChange={(value) => value && setTheme(value)}
          >
            {THEMES.map(({ value, label, icon: Icon }) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="gap-1.5 px-2.5 text-[13px] font-normal pointer-coarse:h-10"
              >
                <Icon className="size-4 stroke-[1.5]" />
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Motion">
        <SettingsRow
          label="Reduce motion"
          description="Follows your system setting: shimmer and scale animations turn off."
          inline
        >
          <span className="text-muted-foreground font-mono text-xs">
            {reducedMotion ? "On (system)" : "Off (system)"}
          </span>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
};
