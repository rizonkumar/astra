import ts from "typescript";
import { describe, expect, it } from "vitest";

import { hashText, offsetAt } from "./edits";
import { EDIT_SCRIPT } from "./page-script";

const SOURCE = `// Grüße 👋
export const App = ({ name }: { name: string }) => {
  const [first, second] = ["日本", "b"];
  return (
    <main className="p-2">
      <h1>{name}</h1>
      <section><p>{first}</p><p title="🎉">{second}</p></section>
      <button type="button" onClick={() => alert(1)}>Go</button>
    </main>
  );
};
`;

const compile = () =>
  ts.transpileModule(SOURCE, {
    fileName: "App.tsx",
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSXDev,
      sourceMap: true,
      inlineSources: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });

interface Helpers {
  originalPosition: (
    map: unknown,
    line: number,
    column: number,
  ) => { source: number; line: number; column: number } | null;
  hashText: (text: string) => string;
  callerIn: (
    stack: string,
  ) => { url: string; line: number; column: number } | null;
  sourceOf: (element: object) => Promise<unknown>;
}

const run = (fetched: Record<string, unknown> = {}): Helpers =>
  new Function(
    "originalFetch",
    "location",
    "window",
    `${EDIT_SCRIPT}\nreturn { originalPosition, hashText, callerIn, sourceOf };`,
  )(
    async (url: string) =>
      url in fetched
        ? {
            ok: true,
            status: 200,
            text: async () => fetched[url],
            json: async () => fetched[url],
          }
        : { ok: false, status: 404 },
    { origin: "http://localhost:5173" },
    {},
  ) as Helpers;

/** Where the compiled code makes each element, as a stack names it. */
const calls = (code: string) =>
  code.split("\n").flatMap((text, index) =>
    [...text.matchAll(/_?jsxs?DEV\w*\("(\w+)"/g)].map((match) => ({
      tag: match[1],
      line: index + 1,
      column: match.index + 1,
    })),
  );

describe("the page's source lookup", () => {
  it("maps each element to its exact `<`", () => {
    const { outputText, sourceMapText } = compile();
    const { originalPosition } = run();
    const map = JSON.parse(sourceMapText!);
    const found = calls(outputText).map(({ tag, line, column }) => {
      const place = originalPosition(map, line, column)!;
      const at = offsetAt(SOURCE, place.line, place.column)!;
      return [tag, SOURCE.slice(at, at + tag.length + 1)];
    });
    expect(found.map(([tag]) => tag).sort()).toEqual(
      ["button", "h1", "main", "p", "p", "section"].sort(),
    );
    for (const [tag, text] of found) expect(text).toBe(`<${tag}`);
  });

  it("gives up on a broken map instead of guessing", () => {
    const { originalPosition } = run();
    expect(originalPosition(null, 1, 1)).toBeNull();
    expect(originalPosition({ mappings: "!!", sources: [] }, 1, 1)).toBeNull();
    expect(
      originalPosition({ mappings: "AAAA", sources: [] }, 9, 1),
    ).toBeNull();
  });

  it("hashes like Flint does", () => {
    const helpers = run();
    for (const text of [SOURCE, "", "a\r\nb\rc", "\ufeffx"]) {
      expect(helpers.hashText(text)).toBe(hashText(text));
    }
  });

  it("finds the caller in stacks of every browser", () => {
    const { callerIn } = run();
    const url = "http://localhost:5173/src/App.tsx?t=1";
    const caller = { url, line: 12, column: 5 };
    expect(
      callerIn(
        `Error: react-stack-top-frame\n    at exports.jsxDEV (http://localhost:5173/node_modules/.vite/deps/react.js:1:2)\n    at App (${url}:12:5)\n    at Object.react_stack_bottom_frame (http://localhost:5173/node_modules/x.js:3:4)`,
      ),
    ).toEqual(caller);
    expect(
      callerIn(
        `exports.jsxDEV@http://localhost:5173/node_modules/.vite/deps/react.js:1:2\nApp@${url}:12:5`,
      ),
    ).toEqual(caller);
    expect(callerIn("Error\n    at <anonymous>")).toBeNull();
  });

  it("goes from an element to its file, and tells packages apart", async () => {
    const { outputText, sourceMapText } = compile();
    const code = outputText.replace(
      /\/\/# sourceMappingURL=.*$/m,
      `//# sourceMappingURL=data:application/json;base64,${Buffer.from(sourceMapText!).toString("base64")}`,
    );
    const url = "http://localhost:5173/src/App.tsx";
    const { sourceOf } = run({ [url]: code });
    const heading = calls(outputText).find(({ tag }) => tag === "h1")!;
    const elementFrom = (address: string) => ({
      __reactFiber$x: {
        _debugStack: {
          stack: `Error\n    at jsxDEV (http://localhost:5173/node_modules/r.js:1:1)\n    at App (${address}:${heading.line}:${heading.column})`,
        },
      },
    });
    expect(await sourceOf(elementFrom(url))).toEqual({
      kind: "module",
      file: "/src/App.tsx",
      line: 6,
      column: 7,
      hash: hashText(SOURCE),
    });
    expect(
      await sourceOf(elementFrom("http://localhost:5173/node_modules/ui.js")),
    ).toEqual({ kind: "library" });
    expect(
      await sourceOf(elementFrom("http://localhost:5173/gone.js")),
    ).toEqual({ kind: "unknown" });
    expect(await sourceOf({})).toBeNull();
  });
});
