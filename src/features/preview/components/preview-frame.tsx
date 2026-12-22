"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type { PreviewFrameState } from "../hooks/use-preview-frame";
import { fitDevice, type PreviewDevice } from "../lib/preview-devices";

const FRAME_PADDING = 24;

interface PreviewFrameProps {
  state: PreviewFrameState;
  device: PreviewDevice;
  allow?: string;
  sandbox?: string;
}

/**
 * The app's frame, filling the pane or held at a device's size. The elements
 * stay the same for every device, so switching never reloads the app.
 */
export const PreviewFrame = ({
  state,
  device,
  allow,
  sandbox,
}: PreviewFrameProps) => {
  const { attach, frame } = state;
  const paneRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = paneRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPane({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fit =
    device === "responsive"
      ? null
      : fitDevice(device, {
          width: pane.width - FRAME_PADDING * 2,
          height: pane.height - FRAME_PADDING * 2,
        });

  return (
    <div
      ref={paneRef}
      className={cn(
        "relative size-full overflow-hidden",
        fit && "bg-muted flex items-center justify-center",
      )}
    >
      <div
        className={cn(
          fit ? "shrink-0 overflow-hidden rounded-lg border" : "size-full",
        )}
        style={
          fit
            ? {
                width: Math.round(fit.width * fit.scale),
                height: Math.round(fit.height * fit.scale),
              }
            : undefined
        }
      >
        <iframe
          key={frame.key}
          ref={attach}
          src={frame.src ?? undefined}
          title="App preview"
          allow={allow}
          sandbox={sandbox}
          className={cn(
            // Light like the white behind it: a page follows its frame's scheme,
            // so a dark Flint would get white text on white.
            "border-0 bg-white scheme-light",
            fit ? "origin-top-left" : "size-full",
          )}
          style={
            fit
              ? {
                  width: fit.width,
                  height: fit.height,
                  transform: `scale(${fit.scale})`,
                }
              : undefined
          }
        />
      </div>
    </div>
  );
};
