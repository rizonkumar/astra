import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

const isApplePlatform = () => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

/** "⌘" on Apple platforms, "Ctrl" elsewhere. Renders "⌘" on the server. */
export const useModifierKey = () =>
  useSyncExternalStore(
    subscribe,
    () => (isApplePlatform() ? "⌘" : "Ctrl"),
    () => "⌘",
  );
