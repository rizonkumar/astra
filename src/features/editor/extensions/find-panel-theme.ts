import { EditorView } from "@codemirror/view";

/** Space above line 1 without the widget; matches theme.ts. */
export const CONTENT_PADDING = 8;
/** Room the open widget needs above the first line. */
export const FIND_SPACE = 48;

/** Styles for the find widget (see find-panel.ts). */
export const findTheme = EditorView.theme({
  // The widget floats over the code; its panel strip takes no room.
  ".cm-panels.cm-panels-top:has(> .cm-find)": {
    border: "none",
    backgroundColor: "transparent",
    height: "0",
  },
  "&:has(.cm-find) .cm-content": { paddingTop: `${FIND_SPACE}px` },
  ".cm-panel.cm-find": {
    position: "absolute",
    top: "8px",
    right: "calc(var(--cm-minimap-width, 0px) + 16px)",
    width: "min(420px, calc(100% - 24px))",
    display: "flex",
    alignItems: "flex-start",
    gap: "2px",
    padding: "4px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    boxShadow: "var(--shadow-overlay)",
    fontFamily: "var(--font-sans)",
    containerType: "inline-size",
  },
  ".cm-find-rows": {
    flex: "1",
    minWidth: "0",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  ".cm-find-row": {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    minWidth: "0",
  },
  ".cm-find-row[hidden]": { display: "none" },
  ".cm-find-field": {
    flex: "1",
    minWidth: "0",
    height: "28px",
    display: "flex",
    alignItems: "center",
    gap: "1px",
    paddingRight: "2px",
    marginRight: "2px",
    borderRadius: "6px",
    border: "1px solid var(--input)",
    backgroundColor: "color-mix(in oklab, var(--muted) 40%, transparent)",
    transition: "border-color 120ms ease, background-color 120ms ease",
  },
  // Same as the app's Input: a quiet border that takes the ring colour.
  ".cm-find-field:hover": {
    borderColor:
      "color-mix(in oklab, var(--muted-foreground) 40%, transparent)",
  },
  ".cm-find-field:focus-within": {
    borderColor: "var(--ring)",
    backgroundColor: "var(--background)",
  },
  ".cm-find-empty .cm-find-row:first-child .cm-find-field": {
    borderColor: "var(--destructive)",
  },
  ".cm-panel input.cm-find-input": {
    flex: "1",
    minWidth: "0",
    height: "100%",
    padding: "0 8px",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--foreground)",
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
  },
  ".cm-find-input::placeholder": { color: "var(--muted-foreground)" },
  ".cm-find-toggle, .cm-find-icon, .cm-find-button": {
    position: "relative",
    flexShrink: "0",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "none",
    borderRadius: "6px",
    background: "transparent",
    color: "var(--muted-foreground)",
    cursor: "pointer",
    transition: "background-color 120ms ease, color 120ms ease",
  },
  ".cm-find-toggle": {
    width: "22px",
    height: "22px",
    borderRadius: "4px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    lineHeight: "1",
  },
  ".cm-find-word": {
    textDecoration: "underline",
    textUnderlineOffset: "3px",
  },
  ".cm-find-icon": { width: "28px", height: "28px" },
  ".cm-find-button": {
    height: "28px",
    padding: "0 8px",
    fontSize: "12px",
    fontWeight: "500",
    color: "var(--foreground)",
  },
  ".cm-find-svg": { width: "16px", height: "16px" },
  ".cm-find-expand .cm-find-svg": { transition: "transform 120ms ease" },
  ".cm-find-expanded .cm-find-svg": { transform: "rotate(90deg)" },
  ".cm-find-toggle:hover, .cm-find-icon:hover, .cm-find-button:hover": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-find-toggle[aria-pressed=true]": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 16%, transparent)",
    color: "var(--foreground)",
  },
  ".cm-find-toggle:focus-visible, .cm-find-icon:focus-visible, .cm-find-button:focus-visible":
    {
      outline: "2px solid var(--ring)",
      outlineOffset: "-2px",
    },
  ".cm-find-count": {
    flexShrink: "0",
    minWidth: "64px",
    padding: "0 6px",
    color: "var(--muted-foreground)",
    fontSize: "11.5px",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    textAlign: "center",
  },
  ".cm-find-empty .cm-find-count": { color: "var(--foreground)" },
  ".cm-find-tip": {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: "0",
    zIndex: "20",
    whiteSpace: "nowrap",
    padding: "3px 7px",
    borderRadius: "6px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    boxShadow: "var(--shadow-overlay)",
    font: "500 11px/16px var(--font-sans)",
    pointerEvents: "none",
    opacity: "0",
    visibility: "hidden",
    transition: "opacity 120ms ease, visibility 0s linear 120ms",
  },
  ".cm-find-tip-shown": {
    opacity: "1",
    visibility: "visible",
    transition: "opacity 120ms ease 400ms, visibility 0s linear 400ms",
  },
  // Narrow editors: the count gives way before the query does.
  "@container (max-width: 300px)": {
    ".cm-find-count": { display: "none" },
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-find-expand .cm-find-svg": { transition: "none" },
    ".cm-find-tip, .cm-find-tip-shown": { transition: "none" },
  },
});
