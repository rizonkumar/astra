import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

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

const compile = (source = SOURCE) =>
  ts.transpileModule(source, {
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
  keepMaps: () => void;
  isOutdated: () => boolean;
  hotUpdate: () => void;
  isHotUpdate: (url: string, startedAt: number) => boolean;
  atRest: <T>(element: object, read: () => T) => T;
}

const run = (
  fetched: Record<string, unknown> = {},
  elements: object[] = [],
  rules: object[] = [],
): Helpers =>
  new Function(
    "originalFetch",
    "location",
    "window",
    "document",
    "toArray",
    `${EDIT_SCRIPT}\nreturn { originalPosition, hashText, callerIn, sourceOf, keepMaps, isOutdated, hotUpdate, isHotUpdate, atRest };`,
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
    {
      getElementsByTagName: () => elements,
      styleSheets: [{ cssRules: rules }],
      adoptedStyleSheets: [],
    },
    (list: ArrayLike<unknown>) => Array.from(list ?? []),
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

/** The module as a dev server sends it, with its map inside. */
const served = (source = SOURCE) => {
  const { outputText, sourceMapText } = compile(source);
  return outputText.replace(
    /\/\/# sourceMappingURL=.*$/m,
    `//# sourceMappingURL=data:application/json;base64,${Buffer.from(sourceMapText!).toString("base64")}`,
  );
};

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
    const code = served();
    const url = "http://localhost:5173/src/App.tsx";
    const { sourceOf } = run({ [url]: code });
    const heading = calls(code).find(({ tag }) => tag === "h1")!;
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
      now: hashText(SOURCE),
    });
    expect(
      await sourceOf(elementFrom("http://localhost:5173/node_modules/ui.js")),
    ).toEqual({ kind: "library" });
    expect(
      await sourceOf(elementFrom("http://localhost:5173/gone.js")),
    ).toEqual({ kind: "unknown" });
    expect(await sourceOf({})).toBeNull();
  });

  it("keeps the code an element was made with through a hot update", async () => {
    const url = "http://localhost:5173/src/App.tsx";
    const fetched: Record<string, unknown> = { [url]: served() };
    const button = calls(served()).find(({ tag }) => tag === "button")!;
    const made = () => ({
      __reactFiber$x: {
        _debugStack: {
          stack: `Error\n    at jsxDEV (http://localhost:5173/node_modules/r.js:1:1)\n    at App (${url}:${button.line}:${button.column})`,
        },
      },
    });
    const elements = [made()];
    const page = run(fetched, elements);
    page.keepMaps();
    await page.sourceOf(elements[0]);

    const after = SOURCE.replace("<h1>", '<h1\n        id="a"\n      >');
    fetched[url] = served(after);
    page.hotUpdate();
    expect(page.isOutdated()).toBe(false);
    expect(await page.sourceOf(elements[0])).toMatchObject({
      line: 8,
      column: 7,
      hash: hashText(SOURCE),
      now: hashText(after),
    });

    // One whose map wasn't kept in time can't be told.
    elements.push(made());
    expect(page.isOutdated()).toBe(true);
    page.keepMaps();
    expect(page.isOutdated()).toBe(false);
  });

  it("tells a hot update from an updated file that loads with the page", () => {
    const load = { loadEventStart: 0 };
    vi.stubGlobal("performance", { getEntriesByType: () => [load] });
    const { isHotUpdate } = run();
    const url = "http://localhost:5173/src/App.tsx?t=1766500000000";
    expect(isHotUpdate(url, 50)).toBe(false);
    load.loadEventStart = 100;
    expect(isHotUpdate(url, 50)).toBe(false);
    expect(isHotUpdate(url, 150)).toBe(true);
    expect(
      isHotUpdate("http://localhost:5173/a.css?t=1766500000000", 150),
    ).toBe(false);
    vi.unstubAllGlobals();
  });

  it("reads a clicked element without its hover style, then puts it back", () => {
    const list = { selectorText: "a.on, a:hover" };
    const nested = { selectorText: "&:hover" };
    const plain = { selectorText: "a" };
    const element = {
      matches: () => true,
      style: { transition: "all 1s" },
      getAttribute: () => "transition: all 1s",
    };
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    const { atRest } = run({}, [], [list, { cssRules: [nested] }, plain]);
    const seen = atRest(element, () => [
      list.selectorText,
      nested.selectorText,
      plain.selectorText,
      element.style.transition,
    ]);
    vi.unstubAllGlobals();
    expect(seen).toEqual(["a.on", ":not(*)", "a", "none"]);
    expect(list.selectorText).toBe("a.on, a:hover");
    expect(nested.selectorText).toBe("&:hover");
    expect(element.style.transition).toBe("all 1s");
  });
});
