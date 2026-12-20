import { useMediaQuery } from "@/hooks/use-media-query";

/** `md` breakpoint match; null during SSR so callers can defer layout. */
export const useIsDesktop = () => useMediaQuery("(min-width: 768px)", null);
