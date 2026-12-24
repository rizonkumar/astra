import { useEffect, useRef, useState } from "react";

/** Rows drawn above and below the ones in view. */
const OVERSCAN = 12;

/** The rows in view of a scroller whose rows are all equally high. */
export const useVisibleRows = (total: number, rowHeight: number) => {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () =>
      setView((current) => {
        // Only a change of rows is worth a render.
        const top = Math.floor(element.scrollTop / rowHeight) * rowHeight;
        const height = element.clientHeight;
        return top === current.top && height === current.height
          ? current
          : { top, height };
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [rowHeight]);
  // Fewer rows after an edit: the scroller itself moves up afterwards.
  const first = Math.min(Math.floor(view.top / rowHeight), total);
  return {
    scroller,
    from: Math.max(0, first - OVERSCAN),
    to: Math.min(total, first + Math.ceil(view.height / rowHeight) + OVERSCAN),
  };
};
