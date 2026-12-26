import { javascript } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { typedName } from "./typed-name";

/** `|` is the cursor. */
const at = (text: string) => {
  const position = text.indexOf("|");
  const state = EditorState.create({
    doc: text.replace("|", ""),
    extensions: javascript({ jsx: true, typescript: true }),
  });
  return typedName(state, position);
};

describe("typedName", () => {
  it("asks after a hyphen only where a name can have one", () => {
    expect(at('const a: A = "flex-|";').asks).toBe(true);
    expect(at("const a = <div aria-| />;").asks).toBe(true);
    expect(at("const a = total -|;").asks).toBe(false);
    expect(at("const a = total-|;").asks).toBe(false);
  });

  it("asks at each step of an import's path", () => {
    expect(at('import a from "@/|";').asks).toBe(true);
    expect(at('import a from "./lib/|";').asks).toBe(true);
    expect(at("const half = total /|;").asks).toBe(false);
  });

  it("asks for names in any language's letters and private members", () => {
    expect(at("const größe = 1; grö|").asks).toBe(true);
    expect(at("class A { #b = 1; c() { this.#| } }").asks).toBe(true);
    expect(at("const a = 1; |").asks).toBe(false);
  });

  it("keeps the list while the name goes on", () => {
    expect(at('const a: A = "fl|";').validFor.test("flex-st")).toBe(true);
    expect(at("fl|").validFor.test("fl-")).toBe(false);
  });
});
