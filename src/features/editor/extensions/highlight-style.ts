import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/**
 * The one syntax highlight style. Colours are the active theme's `--syn-*`
 * variables, so a theme switch (or live preview) recolours every user of it
 * with no reconfiguration: the editor, diff review, read-only views, the
 * minimap and chat code blocks.
 */
export const highlightStyle = HighlightStyle.define([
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
