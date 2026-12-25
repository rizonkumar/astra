import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { askAgent } from "@/features/editor/lib/agent-bridge";

import {
  canStep,
  emptyHistory,
  reportLocation,
  resolveAddress,
  step,
  toPath,
  visit,
} from "../lib/preview-history";
import {
  describePicked,
  parsePreviewMessage,
  type PreviewMessage,
} from "../lib/preview-messages";
import { FLINT_SOURCE } from "../lib/preview-script";
import { useConsoleStore } from "../store/use-console-store";
import { useNetworkStore } from "../store/use-network-store";
import { usePageCheckStore } from "../store/use-page-check-store";
import { useStorageStore } from "../store/use-storage-store";

/**
 * Drives the app's frame: address, back and forward, the element picker, and
 * the console messages the injected script sends. One per visible preview.
 */
export const usePreviewFrame = (previewUrl: string | null) => {
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
  const [server, setServer] = useState(previewUrl);
  const [history, setHistory] = useState(emptyHistory);
  const [frame, setFrame] = useState({ key: 0, src: previewUrl });
  /** The script in the page has reported in, so it can pick elements. */
  const [ready, setReady] = useState(false);
  const [picking, setPicking] = useState(false);
  const [listeners] = useState(
    () => new Set<(message: PreviewMessage) => void>(),
  );

  // A new server is a new app: start from its first page.
  if (server !== previewUrl) {
    setServer(previewUrl);
    setHistory(emptyHistory);
    setFrame(({ key }) => ({ key: key + 1, src: previewUrl }));
    setReady(false);
    setPicking(false);
  }

  const href = history.entries[history.index] ?? previewUrl;

  /** Tells the script in the page something. */
  const post = useCallback(
    (message: { type: string; [key: string]: unknown }) => {
      const target = iframe?.contentWindow;
      if (!target || !previewUrl) return false;
      target.postMessage(
        { ...message, source: FLINT_SOURCE },
        new URL(previewUrl).origin,
      );
      return true;
    },
    [iframe, previewUrl],
  );

  /** Hears the page's messages, once they are checked. */
  const listen = useCallback(
    (listener: (message: PreviewMessage) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    [listeners],
  );

  const setPick = useCallback(
    (on: boolean) => {
      if (post({ type: "pick", on })) setPicking(on);
    },
    [post],
  );

  useEffect(() => {
    if (!previewUrl) return;
    const origin = new URL(previewUrl).origin;
    const isOwnPage = (url: string) => new URL(url).origin === origin;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframe?.contentWindow) {
        return;
      }
      const message = parsePreviewMessage(event.data);
      if (!message) return;
      if (message.type !== "location" || isOwnPage(message.href)) {
        listeners.forEach((listener) => listener(message));
      }
      switch (message.type) {
        case "location":
          if (!isOwnPage(message.href)) return;
          if (message.kind === "load") {
            useConsoleStore.getState().clear();
            useNetworkStore.getState().openPage(origin);
            useStorageStore.getState().pageLoaded();
            usePageCheckStore.getState().pageLoaded();
            setReady(true);
            setPicking(false);
          }
          setHistory((current) =>
            reportLocation(current, message.kind, message.href),
          );
          return;
        case "console":
          useConsoleStore.getState().append(message.entries);
          return;
        case "network":
          useNetworkStore.getState().apply(message.updates, message.skipped);
          return;
        case "storage":
          useStorageStore.getState().receive(message.areas);
          return;
        case "storage-changed":
          useStorageStore.getState().changed(message);
          return;
        case "picked":
          setPicking(false);
          askAgent(describePicked(message.element));
          return;
        case "pick-cancelled":
          setPicking(false);
          return;
        case "checked":
          usePageCheckStore.getState().finish(message);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [iframe, previewUrl, listeners]);

  // Lets the Checks and Storage panels, which have no frame, reach the page.
  useEffect(() => {
    const target = iframe?.contentWindow;
    if (!target || !previewUrl || !ready) return;
    const { origin } = new URL(previewUrl);
    const send = (message: object) =>
      target.postMessage({ source: FLINT_SOURCE, ...message }, origin);
    const disconnect = [
      usePageCheckStore.getState().connect(send),
      useStorageStore.getState().connect(send),
    ];
    return () => disconnect.forEach((leave) => leave());
  }, [iframe, previewUrl, ready]);

  // Escape reaches the app only while it has focus, so listen here as well.
  useEffect(() => {
    if (!picking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPick(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [picking, setPick]);

  const reload = () => {
    setReady(false);
    setPicking(false);
    setFrame(({ key }) => ({ key: key + 1, src: href }));
  };

  /** `replace` keeps the frame out of the browser's own back button. */
  const go = (url: string) => {
    setReady(false);
    setPicking(false);
    iframe?.contentWindow?.location.replace(url);
  };

  const stepBy = (delta: -1 | 1) => {
    const next = step(history, delta);
    if (next === history) return;
    setHistory(next);
    go(next.entries[next.index]);
  };

  /** Opens a typed address; false when it isn't part of the app. */
  const open = (address: string) => {
    if (!previewUrl) return false;
    const url = resolveAddress(address, previewUrl);
    if (!url) {
      toast.error("Only pages of this app open here");
      return false;
    }
    if (url === href) {
      reload();
      return true;
    }
    setHistory(visit(history, url));
    go(url);
    return true;
  };

  return {
    /** The frame's `ref`. */
    attach: setIframe,
    frame,
    href,
    path: href ? toPath(href) : null,
    post,
    listen,
    ready,
    picking,
    canGoBack: canStep(history, -1),
    canGoForward: canStep(history, 1),
    back: () => stepBy(-1),
    forward: () => stepBy(1),
    togglePick: () => setPick(!picking),
    reload,
    open,
  };
};

export type PreviewFrameState = ReturnType<typeof usePreviewFrame>;
