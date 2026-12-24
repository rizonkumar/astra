"use client";

import { ImageIcon, ImageOffIcon } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { useLiveText } from "@/features/editor/hooks/use-live-text";

import type { Id } from "../../../../convex/_generated/dataModel";
import { svgImageUrl, svgSize } from "../lib/svg";
import { ImageView } from "./image-view";

const FALLBACK = { width: 300, height: 150 };

/**
 * An SVG file drawn, following its editor as you type. It is only ever an
 * image: its markup never becomes part of the page.
 */
export const SvgView = ({
  fileId,
  name,
  saved,
}: {
  fileId: Id<"files">;
  name: string;
  /** The file's saved text. */
  saved: string;
}) => {
  const text = useDeferredValue(useLiveText(fileId, saved));
  const url = useMemo(() => svgImageUrl(text), [text]);
  /** The last text that could be drawn: half-typed tags don't blank it. */
  const [drawn, setDrawn] = useState<{ url: string; text: string } | null>(
    null,
  );
  const [failed, setFailed] = useState<string | null>(null);
  const isBroken = url === null || failed === text;

  useEffect(() => {
    if (!url || !text.trim()) return;
    const image = new Image();
    let current = true;
    image.onload = () => {
      if (current) setDrawn({ url, text });
    };
    image.onerror = () => {
      if (current) setFailed(text);
    };
    image.src = url;
    return () => {
      current = false;
    };
  }, [url, text]);

  const size = useMemo(
    () => (drawn && svgSize(drawn.text)) ?? FALLBACK,
    [drawn],
  );
  const bytes = useMemo(() => new TextEncoder().encode(text).length, [text]);

  if (!text.trim()) {
    return (
      <EmptyState icon={ImageIcon} className="size-full">
        This file is empty. What you draw shows here.
      </EmptyState>
    );
  }
  if (!drawn) {
    if (!isBroken) return null;
    return (
      <EmptyState
        icon={ImageOffIcon}
        title="This SVG can't be drawn"
        className="size-full"
      >
        {/\sxmlns\s*=/.test(text)
          ? "Check that every tag is closed."
          : 'Its svg tag needs xmlns="http://www.w3.org/2000/svg".'}
      </EmptyState>
    );
  }
  return (
    <div className="flex size-full flex-col">
      <div className="min-h-0 flex-1">
        <ImageView src={drawn.url} name={name} bytes={bytes} drawing={size} />
      </div>
      {isBroken && (
        <p
          role="status"
          className="text-muted-foreground shrink-0 border-t px-3 py-1.5 text-xs"
        >
          The source can&apos;t be drawn right now. This is how it last looked.
        </p>
      )}
    </div>
  );
};
