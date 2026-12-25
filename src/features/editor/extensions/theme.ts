import { syntaxHighlighting } from "@codemirror/language";
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

import {
  getAppliedThemeId,
  subscribeAppliedTheme,
} from "@/lib/appearance/runtime";

import { highlightStyle } from "./highlight-style";

/**
 * Syntax colours come from the active colour theme: each theme in
 * src/lib/themes sets `--syn-*` on <html>, so one highlight style serves them
 * all and a theme switch (or live preview) needs no reconfiguration.
 */
const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    fontSize: "13px",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "var(--editor-line-height, 1.6)",
    fontVariantLigatures: "var(--code-ligatures, contextual)",
    fontFeatureSettings: "var(--code-font-features, normal)",
  },
  ".cm-content": { caretColor: "var(--primary)", paddingBlock: "8px" },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--primary)",
    borderLeftWidth: "2px",
  },
  ".cm-selectionBackground": {
    backgroundColor: "color-mix(in oklab, var(--primary) 18%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklab, var(--primary) 28%, transparent)",
  },
  ".cm-content ::selection": { backgroundColor: "transparent" },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklab, var(--muted) 45%, transparent)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "color-mix(in oklab, var(--primary) 12%, transparent)",
  },
  ".cm-symbol-use": {
    borderRadius: "2px",
    backgroundColor: "color-mix(in oklab, var(--foreground) 9%, transparent)",
  },
  ".cm-symbol-use-write": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 16%, transparent)",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in oklab, var(--primary) 20%, transparent)",
    outline: "1px solid color-mix(in oklab, var(--primary) 45%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 14%, transparent)",
    outline:
      "1px solid color-mix(in oklab, var(--foreground) 30%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklab, var(--foreground) 28%, transparent)",
    outline:
      "1px solid color-mix(in oklab, var(--foreground) 60%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "color-mix(in oklab, var(--muted-foreground) 70%, transparent)",
    border: "none",
    fontFamily: "var(--font-mono)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "4ch",
    paddingInline: "12px 8px",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
  },
  ".cm-foldGutter .cm-gutterElement": {
    display: "flex",
    alignItems: "center",
    color: "var(--muted-foreground)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--muted)",
    border: "1px solid var(--border)",
    color: "var(--muted-foreground)",
    borderRadius: "4px",
    paddingInline: "4px",
  },
  ".cm-panels": {
    // CodeMirror's own 300 would show through the app's dialogs.
    zIndex: "1",
    backgroundColor: "var(--sidebar)",
    color: "var(--foreground)",
    fontFamily: "var(--font-sans)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel input, .cm-panel button": {
    fontFamily: "var(--font-sans)",
    fontSize: "12px",
  },
  ".cm-textfield": {
    backgroundColor: "var(--muted)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    color: "var(--foreground)",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--muted)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    color: "var(--foreground)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "10px",
    boxShadow: "var(--shadow-overlay)",
    fontFamily: "var(--font-sans)",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--font-mono)",
  },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-lintRange": { backgroundImage: "none" },
  ".cm-lintRange-error": {
    textDecoration: "underline wavy var(--destructive) 1px",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-warning": {
    textDecoration: "underline wavy var(--warning) 1px",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-active": { backgroundColor: "transparent" },
  ".cm-lintPoint:after": { display: "none" },
  ".cm-unused-code": { opacity: "0.55" },
  ".cm-swatch": {
    position: "relative",
    display: "inline-block",
    width: "0.75em",
    height: "0.75em",
    marginRight: "0.35em",
    verticalAlign: "-0.04em",
    borderRadius: "3px",
    // A checkerboard shows through colours that are see-through.
    backgroundImage:
      "linear-gradient(var(--swatch), var(--swatch)), repeating-conic-gradient(var(--muted-foreground) 0 25%, var(--background) 0 50%)",
    backgroundSize: "auto, 6px 6px",
    boxShadow:
      "inset 0 0 0 1px color-mix(in oklab, var(--foreground) 25%, transparent)",
  },
  "button.cm-swatch": { padding: "0", border: "none", cursor: "pointer" },
  // Easier to hit than it looks, and more so with a finger.
  "button.cm-swatch::after": {
    content: '""',
    position: "absolute",
    inset: "-3px",
  },
  ".cm-definition-link": { textDecoration: "underline", cursor: "pointer" },
  ".cm-tooltip.cm-tooltip-hover": { maxWidth: "min(560px, 90vw)" },
  ".cm-tooltip-section:not(:first-child)": {
    borderTop: "1px solid var(--border)",
  },
  ".cm-tooltip-lint": { margin: "0", padding: "4px 0" },
  ".cm-diagnostic": {
    border: "none",
    padding: "4px 10px",
    fontSize: "12.5px",
    lineHeight: "18px",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  ".cm-diagnosticSource": {
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    color: "var(--muted-foreground)",
    opacity: "1",
  },
  ".cm-fixes:not(:empty)": {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px 12px",
    marginTop: "4px",
  },
  ".cm-fix": {
    padding: "0",
    textAlign: "left",
    font: "inherit",
    fontWeight: "500",
    color: "var(--foreground)",
    background: "none",
    border: "none",
    cursor: "pointer",
    textDecoration: "underline",
    textDecorationColor: "var(--border)",
    textUnderlineOffset: "3px",
  },
  ".cm-fix:hover, .cm-fix:focus-visible": {
    textDecorationColor: "currentColor",
  },
  ".cm-type-info": {
    maxHeight: "260px",
    overflow: "auto",
    padding: "6px 10px",
  },
  ".cm-type-signature": {
    margin: "0",
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
    lineHeight: "18px",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  ".cm-type-label": { color: "var(--muted-foreground)" },
  ".cm-type-docs": {
    margin: "0",
    fontSize: "12.5px",
    lineHeight: "18px",
    whiteSpace: "pre-wrap",
    color: "var(--muted-foreground)",
  },
  ".cm-type-signature + .cm-type-docs, .cm-type-docs + .cm-type-docs": {
    marginTop: "6px",
  },
  ".cm-type-docs strong": { fontWeight: "500", color: "var(--foreground)" },
  ".cm-tooltip.cm-parameter-hint": {
    display: "flex",
    maxWidth: "min(560px, calc(100vw - 16px))",
  },
  ".cm-parameter-hint .cm-type-info": { flex: "1", maxHeight: "180px" },
  ".cm-current-parameter": {
    padding: "1px 3px",
    margin: "0 -3px",
    borderRadius: "4px",
    fontWeight: "600",
    backgroundColor: "color-mix(in oklab, var(--foreground) 12%, transparent)",
  },
  ".cm-hint-steps": {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    flexShrink: "0",
    padding: "4px",
    fontSize: "11px",
    lineHeight: "16px",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-hint-step": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "24px",
    height: "24px",
    padding: "0",
    color: "inherit",
    background: "none",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
  },
  ".cm-hint-step:hover": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  "@media (pointer: coarse)": {
    ".cm-hint-step": { width: "40px", height: "40px" },
    "button.cm-swatch": { marginInlineEnd: "0.5em" },
    "button.cm-swatch::after": { inset: "-8px -6px" },
  },
  ".cm-tooltip.cm-completionInfo": {
    maxWidth: "min(420px, 90vw)",
    padding: "0",
  },
  ".cm-completionDetail": {
    marginLeft: "12px",
    fontStyle: "normal",
    color: "var(--muted-foreground)",
  },
  ".cm-ghost-text": {
    color: "var(--ai)",
    opacity: "0.6",
    fontStyle: "italic",
    pointerEvents: "none",
  },
  // ⌘K review: removed lines struck through on a red tint, added lines in tide.
  ".cm-diff-removed": {
    backgroundColor: "color-mix(in oklab, var(--destructive) 12%, transparent)",
  },
  ".cm-diff-removed-text": {
    textDecoration: "line-through",
    textDecorationColor:
      "color-mix(in oklab, var(--destructive) 70%, transparent)",
    color: "var(--muted-foreground)",
  },
  ".cm-diff-hunk": {
    position: "relative",
    fontFamily: "var(--font-mono)",
  },
  ".cm-diff-added": {
    backgroundColor: "color-mix(in oklab, var(--ai) 14%, transparent)",
    boxShadow: "inset 2px 0 0 0 var(--ai)",
    paddingLeft: "6px",
    whiteSpace: "pre",
  },
  ".cm-diff-hunk-actions": {
    position: "absolute",
    right: "8px",
    top: "-22px",
    display: "flex",
    gap: "2px",
    zIndex: "5",
  },
  ".cm-diff-hunk-button": {
    height: "20px",
    padding: "0 6px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    backgroundColor: "var(--popover)",
    color: "var(--foreground)",
    fontFamily: "var(--font-sans)",
    fontSize: "11px",
    cursor: "pointer",
  },
  ".cm-diff-hunk-button:hover": { backgroundColor: "var(--muted)" },
  ".cm-diff-hunk-button:focus-visible": {
    outline: "2px solid var(--ring)",
    outlineOffset: "1px",
  },
  // Tab-to-jump: the next occurrence of a renamed identifier.
  ".cm-next-edit-target": {
    textDecoration: "line-through",
    textDecorationColor: "var(--muted-foreground)",
  },
  ".cm-next-edit-widget": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    marginLeft: "6px",
    fontFamily: "var(--font-sans)",
    fontSize: "11px",
    color: "var(--muted-foreground)",
    verticalAlign: "middle",
    pointerEvents: "none",
  },
  ".cm-next-edit-replacement": {
    color: "var(--ai)",
    fontFamily: "var(--font-mono)",
    fontSize: "inherit",
  },
});

/**
 * Tags the editor root with the applied theme id, so a theme switch (or live
 * preview) reaches every view as an update. The minimap listens for the
 * switch itself and repaints with the new colours.
 */
const themeClass = new Compartment();
const themeAttributes = (id: string) =>
  EditorView.editorAttributes.of({ class: `cm-theme-${id}` });

const themeSync = ViewPlugin.define((view) => {
  const unsubscribe = subscribeAppliedTheme(() => {
    view.dispatch({
      effects: themeClass.reconfigure(themeAttributes(getAppliedThemeId())),
    });
  });
  return { destroy: unsubscribe };
});

const flintTheme: Extension = [editorTheme, syntaxHighlighting(highlightStyle)];

/** The theme plus live theme switching; use this for every editor view. */
export const themeExtensions = (): Extension => [
  flintTheme,
  themeClass.of(themeAttributes(getAppliedThemeId())),
  themeSync,
];
