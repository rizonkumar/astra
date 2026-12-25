import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

/** Where a name can have a hyphen: `"flex-start"`, `aria-label`. */
const HYPHENATED = new Set([
  "String",
  "JSXAttributeValue",
  "JSXAttribute",
  "JSXIdentifier",
]);

/**
 * Whether what is typed before `position` asks for suggestions, and the text
 * they still fit as the name goes on.
 */
export const typedName = (state: EditorState, position: number) => {
  const { from, text } = state.doc.lineAt(position);
  const before = text.slice(0, position - from);
  const { name } = syntaxTree(state).resolveInner(position, -1);
  return HYPHENATED.has(name)
    ? {
        // `/`, `@` and `~` are for the paths imports have.
        asks: /[\p{ID_Continue}$."'`<@~/-]$/u.test(before),
        validFor: /^[\p{ID_Continue}$-]*$/u,
      }
    : {
        asks: /[\p{ID_Continue}$#."'`<]$/u.test(before),
        validFor: /^#?[\p{ID_Continue}$]*$/u,
      };
};
