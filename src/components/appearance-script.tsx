"use client";

import { useLayoutEffect } from "react";

import { applyAppearance } from "@/lib/appearance/apply";
import { APPEARANCE_CONFIG } from "@/lib/appearance/options";

/**
 * Applies the saved theme before the first paint. A server page's HTML runs
 * it as a script. When the browser renders the document itself, as for a
 * `notFound()` page, React never runs scripts and warns about them: there the
 * script is plain text, and the effect does its work before the paint.
 */
export const AppearanceScript = ({
  html,
  nonce,
}: {
  html: string;
  nonce?: string;
}) => {
  useLayoutEffect(() => {
    applyAppearance(APPEARANCE_CONFIG, null);
  }, []);
  return (
    // Browsers hide a nonce from the page, so React sees another value.
    <script
      nonce={nonce}
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
