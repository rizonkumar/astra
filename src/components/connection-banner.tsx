"use client";

import { useConvexConnectionState } from "convex/react";
import { CheckIcon, CloudOffIcon } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Spinner } from "@/components/ui/spinner";
import {
  connectionMessage,
  connectionNotice,
  type ConnectionNotice,
} from "@/lib/connection-status";

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** `navigator.onLine`, live. Assumes online on the server. */
const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

/** How long "Back online" stays before the banner goes. */
const RECOVERED_MS = 2_000;

/**
 * A quiet pill above the status bar when the browser is offline or the
 * Convex connection dropped: what happened, and that edits are kept.
 * Brief drops don't show; when it recovers it says so once, then goes.
 */
export const ConnectionBanner = () => {
  const online = useOnline();
  const state = useConvexConnectionState();
  const connected = state.isWebSocketConnected;
  // Seconds the socket has been closed, counted while it stays closed.
  const [downSeconds, setDownSeconds] = useState(0);
  const [recovered, setRecovered] = useState(false);
  const previous = useRef<ConnectionNotice | null>(null);

  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(
      () => setDownSeconds((seconds) => seconds + 1),
      1_000,
    );
    return () => {
      window.clearInterval(timer);
      setDownSeconds(0);
    };
  }, [connected]);

  const notice = connectionNotice({
    online,
    connected,
    hasEverConnected: state.hasEverConnected,
    downForMs: downSeconds * 1_000,
  });

  // A notice that clears says "Back online" once, then goes.
  useEffect(() => {
    const cleared = notice === null && previous.current !== null;
    previous.current = notice;
    if (!cleared) return;
    setRecovered(true);
    const timer = window.setTimeout(() => setRecovered(false), RECOVERED_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice && !recovered) return null;

  let icon: ReactNode;
  if (notice === null) {
    icon = <CheckIcon aria-hidden className="text-success size-3.5 shrink-0" />;
  } else if (notice === "offline") {
    icon = (
      <CloudOffIcon
        aria-hidden
        className="text-muted-foreground size-3.5 shrink-0 stroke-[1.5]"
      />
    );
  } else {
    icon = <Spinner aria-hidden className="text-muted-foreground size-3.5" />;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-9 z-50 flex justify-center px-4"
    >
      <p className="bg-popover text-popover-foreground shadow-overlay animate-in fade-in-0 slide-in-from-bottom-1 pointer-events-auto flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-xs duration-(--duration-normal)">
        {icon}
        <span className="min-w-0 truncate">
          {notice ? connectionMessage(notice) : "Back online"}
        </span>
      </p>
    </div>
  );
};
