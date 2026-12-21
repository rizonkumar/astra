type Child = Node | string;

/** Tiny DOM builder for CodeMirror widgets and tooltips. */
export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export const kbd = (text: string) =>
  h(
    "kbd",
    {
      className:
        "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-xs border border-border bg-muted px-1 font-mono text-[10.5px] leading-none text-muted-foreground",
    },
    text,
  );

export const isApplePlatform = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

export const modKey = () => (isApplePlatform() ? "⌘" : "Ctrl");

/** Keys as a shortcut label: "⌘⇧K" on Apple, "Ctrl+Shift+K" elsewhere. */
export const keyLabel = (keys: string[]) =>
  isApplePlatform() ? keys.join("") : keys.join("+").replace("⌘", "Ctrl");

export const TOOLBAR_BUTTON =
  "inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50";

/** A 24×24 lucide-style stroke icon from a single path. */
export const svgIcon = (d: string, className: string) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", className);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.appendChild(path);
  return svg;
};
