"use client";

import { useCallback, useState, type ReactNode } from "react";

import { ResizeHandle } from "@/components/resize-handle";
import { cn } from "@/lib/utils";

import { OVERVIEW_WIDTH, useAgentUiStore } from "../store/use-agent-ui-store";

/**
 * What the thread beside it keeps, in pixels. In a 1280px window that leaves
 * just enough for a diff side by side.
 */
const THREAD_ROOM = 350;

/**
 * The Overview beside the thread, resized from its left edge. Until someone
 * does, its width follows the window: on a large one, enough for a diff side
 * by side.
 */
export const OverviewAside = ({ children }: { children: ReactNode }) => {
  const chosen = useAgentUiStore((s) => s.overviewWidth);
  const setWidth = useAgentUiStore((s) => s.setOverviewWidth);
  const [box, setBox] = useState({ width: 0, room: 0 });
  const measure = useCallback((node: HTMLElement | null) => {
    const row = node?.parentElement;
    if (!node || !row) return;
    const observer = new ResizeObserver(() =>
      setBox({ width: node.offsetWidth, room: row.clientWidth }),
    );
    observer.observe(node);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  return (
    <aside
      ref={measure}
      style={
        chosen === null
          ? undefined
          : {
              width: `max(${OVERVIEW_WIDTH.min}px, min(${chosen}px, 100% - ${THREAD_ROOM}px))`,
            }
      }
      className={cn(
        "relative shrink-0 border-l",
        chosen === null &&
          "w-[min(40vw,34rem)] min-[100rem]:w-[min(42vw,46rem)]",
      )}
    >
      <ResizeHandle
        label="Resize the Overview"
        side="left"
        size={box.width}
        min={OVERVIEW_WIDTH.min}
        max={Math.max(OVERVIEW_WIDTH.min, box.room - THREAD_ROOM)}
        onResize={setWidth}
        onReset={() => setWidth(null)}
      />
      {children}
    </aside>
  );
};
