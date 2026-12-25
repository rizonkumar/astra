import type { IconType } from "react-icons";
import {
  SiAnthropic,
  SiDeepseek,
  SiGooglegemini,
  SiOllama,
  SiOpenrouter,
  SiX,
} from "react-icons/si";

import type { ProviderId } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

/** Monochrome glyphs; the others get a tile with two drawn letters. */
const GLYPHS: Partial<Record<ProviderId, IconType>> = {
  google: SiGooglegemini,
  anthropic: SiAnthropic,
  xai: SiX,
  deepseek: SiDeepseek,
  openrouter: SiOpenrouter,
  ollama: SiOllama,
};

/** Drawn, as they are a logo and not text anyone should read. */
const LETTERS: Partial<Record<ProviderId, string>> = {
  // O, A
  openai:
    "M7 8a1.75 2.25 0 1 1-3.5 0a1.75 2.25 0 1 1 3.5 0M8.75 10.25 10.6 5.75 12.5 10.25M9.4 8.9h2.45",
  // G, Q
  groq: "M6.9 6.6A1.75 2.25 0 1 0 7 8.4H5.6M12.4 8a1.75 2.25 0 1 1-3.5 0a1.75 2.25 0 1 1 3.5 0M11.2 9.3l1.3 1.4",
};

/** A provider's mark in the current text colour (never a brand colour). */
export const ProviderMark = ({
  provider,
  className,
}: {
  provider: ProviderId;
  className?: string;
}) => {
  const Glyph = GLYPHS[provider];
  if (Glyph) {
    return <Glyph aria-hidden className={cn("size-4 shrink-0", className)} />;
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4 shrink-0", className)}
    >
      <rect x="0.5" y="0.5" width="15" height="15" rx="3" />
      <path d={LETTERS[provider]} strokeWidth="1.1" />
    </svg>
  );
};
