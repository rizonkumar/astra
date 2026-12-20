"use client";

import { FileIcon, FolderIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { useAppearance } from "@/features/settings/store/use-appearance";
import type { IconThemeId } from "@/lib/appearance/options";
import { cn } from "@/lib/utils";

type IconsModule = typeof import("@react-symbols/icons/utils");

/**
 * The Symbols icon set maps every known file and folder name to an SVG, which
 * makes it a ~640 kB module. It loads in its own chunk after the first paint;
 * until then each icon slot keeps its size so rows don't shift.
 */
let icons: IconsModule | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const loadIcons = () => {
  loading ??= import("@react-symbols/icons/utils").then(
    (module) => {
      icons = module;
      listeners.forEach((listener) => listener());
    },
    () => {
      // Allow a later mount to retry a failed chunk load.
      loading = null;
    },
  );
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  loadIcons();
  return () => {
    listeners.delete(listener);
  };
};

const useIcons = () =>
  useSyncExternalStore(
    subscribe,
    () => icons,
    () => null,
  );

/*
 * The icon theme (Settings → Appearance) decides the look: "color" is the
 * Symbols set as published, "mono" draws the same glyphs in the text colour
 * (CSS on `[data-icon-theme="mono"] .file-icon`), "minimal" is one generic
 * file or folder glyph and skips loading the set.
 */
const useMinimalIcons = (override?: IconThemeId) => {
  const minimal = useAppearance((state) => state.iconTheme === "minimal");
  return override ? override === "minimal" : minimal;
};

const MINIMAL_CLASSES = "text-muted-foreground stroke-[1.5]";

interface FileTypeIconProps {
  fileName: string;
  className?: string;
  /** Draw in this icon theme instead of the user's (Settings samples). */
  iconTheme?: IconThemeId;
}

const SymbolsFileIcon = ({
  fileName,
  className,
  iconTheme,
}: FileTypeIconProps) => {
  const loaded = useIcons();
  if (!loaded) return <span aria-hidden className={className} />;
  return (
    <loaded.FileIcon
      fileName={fileName}
      autoAssign
      data-icon-theme={iconTheme}
      className={cn("file-icon", className)}
    />
  );
};

/** The icon for a file, picked from its name and extension. */
export const FileTypeIcon = (props: FileTypeIconProps) =>
  useMinimalIcons(props.iconTheme) ? (
    <FileIcon aria-hidden className={cn(MINIMAL_CLASSES, props.className)} />
  ) : (
    <SymbolsFileIcon {...props} />
  );

interface FolderTypeIconProps {
  folderName: string;
  className?: string;
  /** Draw in this icon theme instead of the user's (Settings samples). */
  iconTheme?: IconThemeId;
}

const SymbolsFolderIcon = ({
  folderName,
  className,
  iconTheme,
}: FolderTypeIconProps) => {
  const loaded = useIcons();
  if (!loaded) return <span aria-hidden className={className} />;
  return (
    <loaded.FolderIcon
      folderName={folderName}
      data-icon-theme={iconTheme}
      className={cn("file-icon", className)}
    />
  );
};

/** The icon for a folder, picked from its name. */
export const FolderTypeIcon = (props: FolderTypeIconProps) =>
  useMinimalIcons(props.iconTheme) ? (
    <FolderIcon aria-hidden className={cn(MINIMAL_CLASSES, props.className)} />
  ) : (
    <SymbolsFolderIcon {...props} />
  );
