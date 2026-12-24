import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import type { CodeSymbol } from "./protocol";
import { rankSymbols } from "./rank-symbols";
import { symbolsOf } from "./symbols";
import { TsService } from "./ts-service";

const read = (path: string, text: string) =>
  symbolsOf(
    ts,
    // As the language service parses: without parents.
    ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, false),
    path,
  );
const names = (symbols: CodeSymbol[]) =>
  symbols.map(({ name, kind, container }) =>
    [container, `${name}:${kind}`].filter(Boolean).join(">"),
  );

describe("what a file declares", () => {
  it("knows components from functions and other values", () => {
    const symbols = read(
      "app.tsx",
      `export function Page() {
  const handleClick = () => {};
  const count = 1;
  function open() {}
  return <a onClick={handleClick} />;
}
export const Card = React.memo(({ a }: Props) => <b />);
const Title = styled.h1\`x\`;
const Client = new Client();
export const useThing = () => 1;
export const LIMIT = 3, [first, { second }] = pair;
const Button = (() => <i />) satisfies FC;
`,
    );
    expect(names(symbols)).toEqual([
      "Page:component",
      "Page>handleClick:function",
      "Page>open:function",
      "Card:component",
      "Title:component",
      "Client:variable",
      "useThing:function",
      "LIMIT:variable",
      "first:variable",
      "second:variable",
      "Button:component",
    ]);
    expect(symbols[1]).toMatchObject({ line: 2, column: 8, length: 11 });
  });

  it("knows classes, types, namespaces and CommonJS exports", () => {
    expect(
      names(
        read(
          "a.ts",
          `class Store<T> { #x = 1; get size() { return 1; } load() { function step() {} } save = () => {}; constructor() {} }
interface Row { id: string }
type Id = string;
enum Color { Red }
function over(a: string): void;
function over(a: unknown) {}
declare function given(): void;
namespace Api { export const url = ""; export function call() {} }
const api = { get() {} };
exports.getUser = async () => {};
export default function () { const inner = () => 1; }
`,
        ),
      ),
    ).toEqual([
      "Store:class",
      "Store>size:method",
      "Store>load:method",
      "load>step:function",
      "Store>save:method",
      "Row:type",
      "Id:type",
      "Color:enum",
      "over:function",
      "given:function",
      "Api>url:variable",
      "Api>call:function",
      "api:variable",
      "getUser:function",
      "default>inner:function",
    ]);
  });

  it("covers the project's own files and follows its changes", () => {
    const service = new TsService(ts, {});
    service.setFiles([
      { path: "a.ts", text: "export const a = () => 1;" },
      { path: "b.js", text: "function b() {" },
      { path: "data.json", text: "{}" },
    ]);
    service.setPackages(
      [{ path: "node_modules/x/index.d.ts", text: "export const x: 1;" }],
      true,
    );
    expect(names(service.symbols())).toEqual(["a:function", "b:function"]);
    service.setFiles([
      { path: "a.ts", text: "\nexport class A {}" },
      { path: "b.js", text: null },
    ]);
    expect(service.symbols()).toMatchObject([{ name: "A", line: 2 }]);
  });
});

describe("rankSymbols", () => {
  const symbol = (
    name: string,
    kind: CodeSymbol["kind"] = "function",
    container: string | null = null,
  ): CodeSymbol => ({
    name,
    kind,
    container,
    path: "a.ts",
    line: 1,
    column: 0,
    length: name.length,
  });
  const rank = (symbols: CodeSymbol[], query: string) =>
    rankSymbols(symbols, query, 50).found.map((found) => found.symbol.name);

  it("puts the closest name first", () => {
    const all = [
      "restored",
      "useEditorStore",
      "storeFile",
      "Store",
      "setTokenOrRetry",
      "store",
      "other",
    ].map((name) => symbol(name));
    expect(rank(all, "store")).toEqual([
      "store",
      "Store",
      "storeFile",
      "useEditorStore",
      "restored",
      "setTokenOrRetry",
    ]);
  });

  it("finds a name by its initials, and nothing by letters inside words", () => {
    const all = [symbol("QuickOpenContent"), symbol("sequence")];
    expect(rankSymbols(all, "qoc", 5).found).toMatchObject([
      { symbol: { name: "QuickOpenContent" }, indices: [0, 5, 9] },
    ]);
    expect(rank(all, "quick open")).toEqual(["QuickOpenContent"]);
    expect(rank(all, "ec")).toEqual([]);
    expect(rank(all, " ")).toEqual([]);
  });

  it("prefers what is at the top of a file, then functions and classes", () => {
    const { found, total } = rankSymbols(
      [
        symbol("open", "function", "Page"),
        symbol("open", "variable"),
        symbol("open", "class"),
      ],
      "open",
      2,
    );
    expect(found.map((item) => item.symbol.kind)).toEqual([
      "class",
      "variable",
    ]);
    expect(total).toBe(3);
  });
});
