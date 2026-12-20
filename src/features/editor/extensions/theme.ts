import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

import {
  getAppliedThemeId,
  subscribeAppliedTheme,
} from "@/lib/appearance/runtime";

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
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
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
  ".cm-minimap-gutter": { borderLeft: "1px solid var(--border)" },
  ".cm-minimap-gutter .cm-minimap-inner": {
    backgroundColor: "var(--background)",
  },
});

const highlightStyle = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword],
    color: "var(--syn-keyword)",
  },
  {
    tag: [t.string, t.special(t.string), t.character],
    color: "var(--syn-string)",
  },
  {
    tag: [t.number, t.bool, t.null, t.atom, t.unit],
    color: "var(--syn-number)",
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
    color: "var(--syn-function)",
  },
  {
    tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)],
    color: "var(--syn-type)",
  },
  { tag: [t.propertyName, t.labelName], color: "var(--syn-property)" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "var(--syn-comment)",
    fontStyle: "italic",
  },
  { tag: [t.tagName, t.angleBracket], color: "var(--syn-tag)" },
  { tag: t.attributeName, color: "var(--syn-attribute)" },
  { tag: [t.regexp, t.escape], color: "var(--syn-regexp)" },
  { tag: [t.operator, t.derefOperator], color: "var(--syn-operator)" },
  {
    tag: [t.punctuation, t.separator, t.bracket],
    color: "var(--syn-punctuation)",
  },
  {
    tag: [t.variableName, t.definition(t.variableName)],
    color: "var(--syn-variable)",
  },
  { tag: t.heading, color: "var(--primary)", fontWeight: "600" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  {
    tag: [t.link, t.url],
    color: "var(--syn-function)",
    textDecoration: "underline",
  },
  { tag: t.invalid, color: "var(--destructive)" },
  { tag: t.meta, color: "var(--muted-foreground)" },
]);

/**
 * Tags the editor root with the applied theme id. The minimap caches token
 * colours until the editor's classes change, so a theme switch has to show
 * up there.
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
