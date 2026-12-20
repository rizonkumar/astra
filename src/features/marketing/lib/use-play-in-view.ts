"use client";

import { useEffect, useRef } from "react";

/** Resolves after `ms`, or rejects as soon as `signal` aborts. */
export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface PlayInViewOptions {
  /** Share of the element that must be visible before the script starts. */
  threshold?: number;
  /** Keep replaying while visible (the hero) or play once (a chapter). */
  loop?: boolean;
}

/**
 * Runs an illustration's script while its element is on screen. The script
 * stops when the element leaves the viewport, the tab hides, or the user
 * prefers reduced motion, in which case the server-rendered final frame stays.
 */
export const usePlayInView = <T extends HTMLElement>(
  script: (signal: AbortSignal, element: T) => Promise<void>,
  { threshold = 0.35, loop = false }: PlayInViewOptions = {},
) => {
  const ref = useRef<T>(null);
  const scriptRef = useRef(script);

  useEffect(() => {
    scriptRef.current = script;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element || prefersReducedMotion()) return;

    let controller: AbortController | null = null;
    let played = false;

    const stop = () => {
      controller?.abort(new DOMException("stopped", "AbortError"));
      controller = null;
    };

    const start = async () => {
      if (controller || (played && !loop)) return;
      const current = new AbortController();
      controller = current;
      try {
        do {
          await scriptRef.current(current.signal, element);
          played = true;
        } while (loop && !current.signal.aborted);
      } catch {
        // Aborted: the element left the screen. The scene keeps its frame.
      } finally {
        if (controller === current) controller = null;
      }
    };

    let visible = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible && document.visibilityState === "visible") void start();
        else stop();
      },
      { threshold },
    );
    const onVisibility = () => {
      if (document.visibilityState !== "visible") stop();
      else if (visible) void start();
    };

    observer.observe(element);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [threshold, loop]);

  return ref;
};
