"use client";

import { useSyncExternalStore } from "react";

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

interface FileTypeIconProps {
  fileName: string;
  className?: string;
}

/** The Symbols icon for a file, picked from its name and extension. */
export const FileTypeIcon = ({ fileName, className }: FileTypeIconProps) => {
  const loaded = useIcons();
  if (!loaded) return <span aria-hidden className={className} />;
  return (
    <loaded.FileIcon fileName={fileName} autoAssign className={className} />
  );
};

interface FolderTypeIconProps {
  folderName: string;
  className?: string;
}

/** The Symbols icon for a folder, picked from its name. */
export const FolderTypeIcon = ({
  folderName,
  className,
}: FolderTypeIconProps) => {
  const loaded = useIcons();
  if (!loaded) return <span aria-hidden className={className} />;
  return <loaded.FolderIcon folderName={folderName} className={className} />;
};
