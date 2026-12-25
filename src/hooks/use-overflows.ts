import { useEffect, useRef, useState } from "react";

/** Whether the element's content is wider than it, so it scrolls sideways. */
export const useOverflows = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setOverflows(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Its own box stays when what is in it grows.
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return { ref, overflows };
};
