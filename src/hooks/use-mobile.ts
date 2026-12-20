import { useMediaQuery } from "./use-media-query";

/** True below the `md` breakpoint. Always false during SSR. */
export const useIsMobile = () => useMediaQuery("(max-width: 767px)");
