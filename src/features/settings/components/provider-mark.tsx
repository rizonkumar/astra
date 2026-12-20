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

/** Monochrome glyphs; providers without one get a two-letter tile. */
const GLYPHS: Partial<Record<ProviderId, IconType>> = {
  google: SiGooglegemini,
  anthropic: SiAnthropic,
  xai: SiX,
  deepseek: SiDeepseek,
  openrouter: SiOpenrouter,
  ollama: SiOllama,
};

const INITIALS: Record<ProviderId, string> = {
  google: "GE",
  openai: "OA",
  anthropic: "AN",
  xai: "XA",
  groq: "GQ",
  deepseek: "DS",
  openrouter: "OR",
  ollama: "OL",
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
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[3px] border border-current font-mono text-[7.5px] leading-none font-semibold tracking-tight",
        className,
      )}
    >
      {INITIALS[provider]}
    </span>
  );
};
