import { useEffect, useRef, useState } from "react";

const NONE = { start: false, end: false };

/**
 * Which sides of an element that scrolls sideways hide more of it. Give it
 * `ref` and `fade`, and it fades out on those sides (`data-fade-*` in
 * globals.css); `overflows` is true while there is anything to scroll to.
 */
export const useScrollEdges = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState(NONE);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const { scrollLeft, scrollWidth, clientWidth } = element;
      const start = scrollLeft > 1;
      const end = scrollLeft + clientWidth < scrollWidth - 1;
      setEdges((current) =>
        current.start === start && current.end === end
          ? current
          : { start, end },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Its own box stays when what is in it grows.
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);
  return {
    ref,
    overflows: edges.start || edges.end,
    fade: {
      "data-fade-start": edges.start || undefined,
      "data-fade-end": edges.end || undefined,
    },
  };
};
