import { typescriptLanguage } from "@codemirror/lang-javascript";
import { highlightCode } from "@lezer/highlight";

import { h } from "@/features/editor/extensions/dom";
import { highlightStyle } from "@/features/editor/extensions/highlight-style";

/**
 * A type signature in the editor's own colours. `strong` is the part of it
 * to point out, such as the parameter being typed.
 */
export const renderSignature = (
  signature: string,
  strong?: { from: number; to: number },
) => {
  const code = h("pre", { className: "cm-type-signature" });
  // "(alias) const x: string" and the like aren't code, so start after them.
  const label = /^\([\w ]+\) /.exec(signature)?.[0] ?? "";
  if (label) code.append(h("span", { className: "cm-type-label" }, label));
  const current = h("strong", { className: "cm-current-parameter" });
  let at = label.length;
  const add = (text: string, classes: string) => {
    if (!text) return;
    const inside = strong && at >= strong.from && at < strong.to;
    if (inside && !current.parentNode) {
      code.append(current);
    }
    (inside ? current : code).append(
      classes ? h("span", { className: classes }, text) : text,
    );
    at += text.length;
  };
  /** Cuts a piece where the part to point out starts and ends. */
  const addPiece = (text: string, classes: string) => {
    let rest = text;
    for (const edge of strong ? [strong.from, strong.to] : []) {
      const cut = edge - at;
      if (cut <= 0 || cut >= rest.length) continue;
      add(rest.slice(0, cut), classes);
      rest = rest.slice(cut);
    }
    add(rest, classes);
  };
  const text = signature.slice(label.length);
  highlightCode(
    text,
    typescriptLanguage.parser.parse(text),
    highlightStyle,
    addPiece,
    () => add("\n", ""),
  );
  return code;
};
