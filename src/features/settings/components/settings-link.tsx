"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { settingsPlace } from "../lib/settings-place";
import { openSettings } from "../store/use-settings-dialog";

/** A button to the settings an error's message names; nothing if it names none. */
export const SettingsLink = ({
  message,
  className,
}: {
  message: string | null | undefined;
  className?: string;
}) => {
  const place = message ? settingsPlace(message) : null;
  if (!place) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={cn("self-start", className)}
      onClick={() => openSettings(place.section, place.page)}
    >
      {place.label}
    </Button>
  );
};
