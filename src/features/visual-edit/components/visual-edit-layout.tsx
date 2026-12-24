"use client";

import { useCallback, useState, type ReactNode } from "react";

import { ResizeHandle } from "@/components/resize-handle";
import { cn } from "@/lib/utils";

import type { VisualEdit } from "../hooks/use-visual-edit";
import { DEFAULT_SIZE, placePanel } from "../lib/panel-size";
import { usePanelStore } from "../store/use-panel-store";
import { VisualEditPanel } from "./visual-edit-panel";

/**
 * The page, with the editing panel while it is edited: beside it, or below in
 * a narrow pane. The page and the panel stay the same elements either way, so
 * resizing never reloads the app or drops what was typed.
 */
export const VisualEditLayout = ({
  edit,
  children,
}: {
  edit: VisualEdit;
  children: ReactNode;
}) => {
  const [pane, setPane] = useState({ width: 0, height: 0 });
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // Nothing while the preview is hidden: keep what it was.
      if (width > 0 && height > 0) setPane({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const width = usePanelStore((store) => store.width);
  const share = usePanelStore((store) => store.share);
  const setSize = usePanelStore((store) => store.setSize);
  const { below, size, min, max } = placePanel(pane, { width, share });

  return (
    <div
      ref={measure}
      className={cn("flex size-full min-h-0", below && "flex-col")}
    >
      <div className="min-h-0 min-w-0 flex-1">{children}</div>
      {edit.state.on && (
        <VisualEditPanel
          edit={edit}
          below={below}
          size={size}
          handle={
            <ResizeHandle
              label="Resize the editing panel"
              side={below ? "top" : "left"}
              size={size}
              min={min}
              max={max}
              onResize={(next) =>
                setSize(below ? { share: next / pane.height } : { width: next })
              }
              onReset={() =>
                setSize(
                  below
                    ? { share: DEFAULT_SIZE.share }
                    : { width: DEFAULT_SIZE.width },
                )
              }
            />
          }
        />
      )}
    </div>
  );
};
