import { useEffect, useState } from "react";

const SAMPLE = "mmmmmmmmmmlliWW10OQ@#";
const BASES = ["monospace", "serif", "sans-serif"];

/**
 * Whether a locally installed font family exists. `document.fonts.check()`
 * reports true for any family it has no @font-face for, so this measures a
 * sample against each generic fallback instead: an installed font changes the
 * width for at least one of them.
 */
export const isFontAvailable = (family: string) => {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const quoted = `"${family.replace(/["\\]/g, "")}"`;
  return BASES.some((base) => {
    context.font = `72px ${base}`;
    const fallback = context.measureText(SAMPLE).width;
    context.font = `72px ${quoted}, ${base}`;
    return context.measureText(SAMPLE).width !== fallback;
  });
};

/** null while there's no name to check or the check hasn't settled yet. */
export const useFontAvailable = (family: string) => {
  const [checked, setChecked] = useState<{
    name: string;
    available: boolean;
  } | null>(null);
  const name = family.trim();
  useEffect(() => {
    if (!name) return;
    // Wait for typing to settle; measuring on every key is wasted work.
    const timer = setTimeout(
      () => setChecked({ name, available: isFontAvailable(name) }),
      250,
    );
    return () => clearTimeout(timer);
  }, [name]);
  // A result only counts for the name it was measured for.
  return name && checked?.name === name ? checked.available : null;
};
