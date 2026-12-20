import { getGuideLeft } from "./constants";

/** One vertical guide per ancestor level, under each ancestor's chevron. */
export const IndentGuides = ({ level }: { level: number }) =>
  Array.from({ length: level }, (_, depth) => (
    <span
      key={depth}
      aria-hidden
      className="tree-guide"
      style={{ left: getGuideLeft(depth) }}
    />
  ));
