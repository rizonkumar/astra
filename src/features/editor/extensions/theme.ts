import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

/**
 * Syntax palette. Values live in CSS custom properties on the editor root so
 * the `.dark` class on <html> switches them with the rest of the app. Tide
 * (`--ai`) is reserved for AI-authored content and never used for syntax.
 */
const SYNTAX_LIGHT = {
  "--syn-keyword": "oklch(0.52 0.16 25)",
  "--syn-string": "oklch(0.5 0.12 140)",
  "--syn-number": "oklch(0.55 0.14 45)",
  "--syn-function": "oklch(0.48 0.12 245)",
  "--syn-type": "oklch(0.52 0.12 350)",
  "--syn-property": "oklch(0.42 0.04 255)",
  "--syn-comment": "oklch(0.58 0.012 255)",
  "--syn-tag": "oklch(0.52 0.16 25)",
  "--syn-attribute": "oklch(0.55 0.14 45)",
  "--syn-regexp": "oklch(0.5 0.12 160)",
};

const SYNTAX_DARK = {
  "--syn-keyword": "oklch(0.76 0.12 25)",
  "--syn-string": "oklch(0.8 0.1 135)",
  "--syn-number": "oklch(0.8 0.1 45)",
  "--syn-function": "oklch(0.8 0.08 240)",
  "--syn-type": "oklch(0.82 0.08 350)",
  "--syn-property": "oklch(0.84 0.025 255)",
  "--syn-comment": "oklch(0.56 0.012 255)",
  "--syn-tag": "oklch(0.76 0.12 25)",
  "--syn-attribute": "oklch(0.8 0.1 45)",
  "--syn-regexp": "oklch(0.8 0.1 160)",
};

const editorTheme = EditorView.theme({
  "&": {
    ...SYNTAX_LIGHT,
    height: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    fontSize: "13px",
  },
  ".dark &": SYNTAX_DARK,
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "1.6",
    fontVariantLigatures: "contextual",
  },
  ".cm-content": { caretColor: "var(--primary)", paddingBlock: "8px" },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--primary)",
    borderLeftWidth: "2px",
  },
  ".cm-selectionBackground": {
    backgroundColor: "color-mix(in oklch, var(--primary) 18%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklch, var(--primary) 28%, transparent)",
  },
  ".cm-content ::selection": { backgroundColor: "transparent" },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklch, var(--muted) 45%, transparent)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "color-mix(in oklch, var(--primary) 12%, transparent)",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in oklch, var(--primary) 20%, transparent)",
    outline: "1px solid color-mix(in oklch, var(--primary) 45%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklch, var(--foreground) 14%, transparent)",
    outline:
      "1px solid color-mix(in oklch, var(--foreground) 30%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklch, var(--foreground) 28%, transparent)",
    outline:
      "1px solid color-mix(in oklch, var(--foreground) 60%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "color-mix(in oklch, var(--muted-foreground) 70%, transparent)",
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
    backgroundColor: "color-mix(in oklch, var(--destructive) 12%, transparent)",
  },
  ".cm-diff-removed-text": {
    textDecoration: "line-through",
    textDecorationColor:
      "color-mix(in oklch, var(--destructive) 70%, transparent)",
    color: "var(--muted-foreground)",
  },
  ".cm-diff-hunk": {
    position: "relative",
    fontFamily: "var(--font-mono)",
  },
  ".cm-diff-added": {
    backgroundColor: "color-mix(in oklch, var(--ai) 14%, transparent)",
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
  {
    tag: [t.operator, t.punctuation, t.separator, t.bracket],
    color: "var(--muted-foreground)",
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

export const flintTheme: Extension = [
  editorTheme,
  syntaxHighlighting(highlightStyle),
];
