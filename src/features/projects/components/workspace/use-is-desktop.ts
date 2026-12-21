import { useMediaQuery } from "@/hooks/use-media-query";

/** The `md` breakpoint. */
export const DESKTOP_QUERY = "(min-width: 768px)";

/** `md` breakpoint match; null during SSR so callers can defer layout. */
export const useIsDesktop = () => useMediaQuery(DESKTOP_QUERY, null);
