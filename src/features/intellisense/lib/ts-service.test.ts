import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import type { Indent } from "@/features/editor/store/use-file-style";

import { PackageTypes, type TypesFs } from "./package-types";
import { packageOf, packagesIn, typesPackageOf } from "./packages";
import { TsService } from "./ts-service";

const folder = path.join(process.cwd(), "node_modules/typescript/lib");
const libs = Object.fromEntries(
  readdirSync(folder)
    .filter((name) => /^lib\..*d\.ts$/.test(name))
    .map((name) => [name, readFileSync(path.join(folder, name), "utf8")]),
);

const create = (files: Record<string, string>) => {
  const service = new TsService(ts, libs);
  service.setFiles(
    Object.entries(files).map(([name, text]) => ({ path: name, text })),
  );
  return service;
};

const codes = (service: TsService, name: string) =>
  service
    .diagnostics(name)
    .filter(({ severity }) => severity !== "unused")
    .map(({ code }) => code);

const UTIL = `/** Adds two numbers. */
export const add = (a: number, b: number) => a + b;
`;

describe("diagnostics", () => {
  it("reports type errors with positions", () => {
    const service = create({
      "src/a.ts": `import { add } from "./util";\nadd("1", 2);\n`,
      "src/util.ts": UTIL,
    });
    service.setPackages([], true);
    const [error] = service.diagnostics("src/a.ts");
    expect(error).toMatchObject({
      code: 2345,
      severity: "error",
      line: 2,
      column: 5,
    });
  });

  it("holds back errors that missing package types could cause", () => {
    const service = create({
      "a.ts": `import { z } from "zod";
import logo from "./logo.svg";
import { gone } from "./gone";
export const env = process.env.X;
const fixed = 1;
fixed = 2;
missing();
export { z, logo, gone };
`,
    });
    expect(codes(service, "a.ts").sort()).toEqual([2304, 2307, 2588]);
    service.setPackages([], true);
    expect(codes(service, "a.ts")).toContain(2580);
    expect(codes(service, "a.ts").filter((code) => code === 2307)).toHaveLength(
      3,
    );
  });

  it("reports plain mismatches also before package types are there", () => {
    const service = create({
      "tsconfig.json": `{ "compilerOptions": { "strict": true } }`,
      "a.ts": `import { ok } from "pkg";
const total: number = "twelve";
const size: "s" | "m" = "large";
const add = (a: number, b: number) => a + b;
add("1", 2);
add(1);
export { total, size };
// What an untyped guard would have ruled out may be fine.
export const guarded = (value: string | number, size: string) => {
  ok(typeof value === "string");
  const text: string = value;
  const known: "s" | "m" = size;
  const some: string = ["a"].find(ok);
  return [text, known, some];
};
`,
    });
    const lines = () =>
      service.errors("a.ts").map(({ line, code }) => [line, code]);
    expect(lines()).toEqual([
      [2, 2322],
      [3, 2322],
      [5, 2345],
      [6, 2554],
    ]);
    service.setPackages([], true);
    expect(lines()).toHaveLength(8);
  });

  it("fades unused code instead of reporting it", () => {
    const service = create({ "a.ts": "const unused = 1;\nexport {};\n" });
    expect(service.diagnostics("a.ts")).toMatchObject([{ severity: "unused" }]);
    expect(service.errors("a.ts")).toEqual([]);
  });

  it("follows edits and deletions in other files", () => {
    const service = create({
      "a.ts": `import { add } from "./util";\nadd(1, 2);\n`,
      "util.ts": UTIL,
    });
    expect(service.diagnostics("a.ts")).toEqual([]);
    service.setFiles([{ path: "util.ts", text: "export const sub = 1;" }]);
    service.setPackages([], true);
    expect(codes(service, "a.ts")).toEqual([2305]);
    service.setFiles([{ path: "util.ts", text: null }]);
    expect(codes(service, "a.ts")).toEqual([2307]);
  });

  it("uses the project's configuration, including Vite's references", () => {
    const source = {
      "src/a.ts": "export const f = (x) => x;\n",
      "tsconfig.json": `{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }`,
      "tsconfig.node.json": `{ "compilerOptions": {} }`,
    };
    const strict = create({
      ...source,
      "tsconfig.app.json": `{ /* comment */ "compilerOptions": { "strict": true } }`,
    });
    strict.setPackages([], true);
    expect(codes(strict, "src/a.ts")).toEqual([7006]);
    const loose = create({
      ...source,
      "tsconfig.app.json": `{ "compilerOptions": { "strict": false } }`,
    });
    loose.setPackages([], true);
    expect(codes(loose, "src/a.ts")).toEqual([]);
  });

  it("keeps offsets in step with an editor that only has LF", () => {
    const service = create({ "a.ts": "const a = 1;\r\na = 2;\r\nexport {};" });
    expect(service.diagnostics("a.ts")[0]).toMatchObject({ from: 13, to: 14 });
  });
});

describe("editing help", () => {
  const files = {
    "src/a.ts": `import { add } from "./util";\nconst total = add(1, 2);\ntotal.toFi`,
    "src/util.ts": UTIL,
    "src/b.ts": "ad",
  };

  it("completes members by type", () => {
    const service = create(files);
    const result = service.completions("src/a.ts", files["src/a.ts"].length);
    expect(result?.entries[0]).toMatchObject({ label: "toFixed" });
    expect(result?.from).toBe(files["src/a.ts"].length - 4);
  });

  it("offers an import and the edit that adds it", () => {
    const service = create(files);
    const entry = service
      .completions("src/b.ts", 2)
      ?.entries.find(({ label, source }) => label === "add" && source);
    expect(entry).toBeDefined();
    const details = service.completionDetails("src/b.ts", 2, entry!);
    expect(details?.edits[0].text).toMatch(/import \{ add \} from "\.\/util";/);
    expect(details?.documentation).toBe("Adds two numbers.");
  });

  it("shows types, definitions and references", () => {
    const service = create(files);
    const at = files["src/a.ts"].indexOf("add(1");
    expect(service.hover("src/a.ts", at)).toMatchObject({
      signature: expect.stringContaining("add(a: number, b: number): number"),
      documentation: "Adds two numbers.",
    });
    expect(service.definition("src/a.ts", at)).toMatchObject([
      { path: "src/util.ts", line: 2, column: 13, external: false },
    ]);
    expect(service.references("src/a.ts", at)).toHaveLength(3);
    const toFixed = service.definition(
      "src/a.ts",
      files["src/a.ts"].indexOf("total ="),
    );
    expect(toFixed).toHaveLength(1);
  });
});

describe("completing a name that isn't plain letters", () => {
  const complete = (name: string, text: string) => {
    const at = text.indexOf("|");
    const service = create({
      "tsconfig.json": `{ "compilerOptions": { "jsx": "preserve" } }`,
      [name]: text.replace("|", ""),
    });
    const found = service.completions(name, at);
    return {
      typed: text.slice(found?.from, at),
      labels: found?.entries.map(({ label }) => label) ?? [],
    };
  };

  it("goes on after a hyphen in a string", () => {
    const { typed, labels } = complete(
      "a.ts",
      `interface A { align: "flex-start" }\nconst a: A = { align: "flex-s|" };\n`,
    );
    expect(typed).toBe("flex-s");
    expect(labels).toEqual(["flex-start"]);
  });

  it("goes on after a hyphen in an attribute", () => {
    const { typed, labels } = complete(
      "a.tsx",
      `export {};
declare global { namespace JSX { interface IntrinsicElements {
  div: { "aria-label"?: string; "aria-hidden"?: boolean };
} } }
const a = <div aria-l| />;
`,
    );
    expect(typed).toBe("aria-l");
    expect(labels).toEqual(["aria-label"]);
  });

  it("knows a private member and letters of any language", () => {
    const own = complete(
      "a.ts",
      "class A { #price = 1; get() { return this.#pr|; } }\n",
    );
    expect(own).toMatchObject({ typed: "#pr", labels: ["#price"] });
    const german = complete("a.ts", "const größe = 1;\ngrö|;\n");
    expect(german.typed).toBe("grö");
    expect(german.labels[0]).toBe("größe");
  });
});

describe("completing an import's path", () => {
  const paths = (specifier: string) => {
    const text = `import { a } from "${specifier}|";\n`;
    const at = text.indexOf("|");
    const service = create({
      "tsconfig.json": `{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "@lib/*": ["./src/lib/*"] } } }`,
      "package.json": `{
        "dependencies": { "react": "1", "react-dom": "1", "@ui/tabs": "1" },
        "devDependencies": { "@types/react": "1", "@ui/slot": "1" }
      }`,
      "src/app/page.tsx": text.replace("|", ""),
      "src/app/foo-bar.tsx": "",
      "src/app/parts/list.ts": "",
      "src/lib/use-it.ts": "",
    });
    const found = service.completions("src/app/page.tsx", at);
    return {
      typed: text.slice(found?.from, at),
      labels: found?.entries.map(({ label }) => label) ?? [],
    };
  };

  it("lists what a folder has", () => {
    expect(paths("./").labels).toEqual(["foo-bar", "parts"]);
    expect(paths("./foo-b")).toEqual({ typed: "foo-b", labels: ["foo-bar"] });
    expect(paths("../lib/").labels).toEqual(["use-it"]);
  });

  it("follows the project's aliases", () => {
    expect(paths("@/").labels).toEqual(["app", "lib"]);
    expect(paths("@lib/us").labels).toEqual(["use-it"]);
    expect(paths("@/lib/use-")).toEqual({ typed: "use-", labels: ["use-it"] });
  });

  it("lists the packages in package.json, by their scope too", () => {
    expect(paths("react-")).toEqual({
      typed: "react-",
      labels: ["react-dom"],
    });
    expect(paths("@u").labels).toEqual(["@ui/slot", "@ui/tabs"]);
    expect(paths("@ui/ta")).toEqual({
      typed: "@ui/ta",
      labels: ["@ui/tabs"],
    });
  });
});

describe("packages", () => {
  it("names the package behind an import", () => {
    expect(packageOf("@scope/a/b")).toBe("@scope/a");
    expect(packageOf("react/jsx-runtime")).toBe("react");
    expect(packageOf("node:fs")).toBe("@types/node");
    expect(packageOf("fs/promises")).toBe("@types/node");
    expect(packageOf("./a")).toBeNull();
    expect(packageOf("@/lib/a")).toBeNull();
    expect(typesPackageOf("@scope/a")).toBe("@types/scope__a");
    expect([
      ...packagesIn(
        `/// <reference types="node" />\nimport type { A } from "csstype";\nexport * from "./b";`,
      ),
    ]).toEqual(["csstype", "@types/node"]);
  });

  const container = (files: Record<string, string>): TypesFs => ({
    readdir: async (folderPath) => {
      const names = new Map<string, boolean>();
      for (const name of Object.keys(files)) {
        if (!name.startsWith(`${folderPath}/`)) continue;
        const [first, ...rest] = name.slice(folderPath.length + 1).split("/");
        names.set(first, rest.length > 0);
      }
      if (names.size === 0) throw new Error("ENOENT");
      return [...names].map(([name, isFolder]) => ({
        name,
        isDirectory: () => isFolder,
      }));
    },
    readFile: async (name) => files[name],
  });

  it("loads types, @types fallbacks and what they import", async () => {
    const types = new PackageTypes(
      container({
        "node_modules/react/package.json": "{}",
        "node_modules/react/index.js": "",
        "node_modules/@types/react/package.json": `{ "types": "index.d.ts" }`,
        "node_modules/@types/react/index.d.ts": `import * as CSS from "csstype";
export interface Props { style?: CSS.Style }`,
        "node_modules/csstype/package.json": `{ "types": "index.d.ts" }`,
        "node_modules/csstype/index.d.ts":
          "export type Style = { color: string };",
      }),
    );
    const files = await types.load(["react", "missing"]);
    expect(files.map(({ path: name }) => name)).toContain(
      "node_modules/csstype/index.d.ts",
    );
    expect(await types.load(["react"])).toEqual([]);

    const service = create({
      "a.ts": `import type { Props } from "react";\nexport const p: Props = { style: { color: 1 } };\n`,
    });
    expect(service.neededPackages()).toEqual(["react"]);
    service.setPackages(files, true);
    expect(codes(service, "a.ts")).toEqual([2322]);
  });
});

/** The text after `edits`, which are in order and don't overlap. */
const edited = (
  text: string,
  edits: { from: number; to: number; text: string }[],
) =>
  [...edits]
    .reverse()
    .reduce(
      (result, edit) =>
        result.slice(0, edit.from) + edit.text + result.slice(edit.to),
      text,
    );

describe("rename", () => {
  const USE = `import { add } from "./util";
const total = add(1, 2);
export const all = { add, total };
`;
  const files = { "src/a.ts": USE, "src/util.ts": UTIL };

  it("changes a name in every file, keeping what others see the same", () => {
    const service = create(files);
    const position = UTIL.indexOf("add =");
    expect(service.renameTarget("src/util.ts", position)).toMatchObject({
      name: "add",
      files: expect.arrayContaining(["src/util.ts", "src/a.ts"]),
    });
    const changes = service.rename("src/util.ts", position, "sum");
    const after = Object.fromEntries(
      changes.map(({ path, edits }) => [
        path,
        edited(files[path as keyof typeof files], edits),
      ]),
    );
    expect(after["src/util.ts"]).toContain("export const sum =");
    service.setFiles(
      Object.entries(after).map(([path, text]) => ({ path, text })),
    );
    service.setPackages([], true);
    expect(codes(service, "src/a.ts")).toEqual([]);
    expect(after["src/a.ts"]).toMatchInlineSnapshot(`
      "import { sum } from "./util";
      const total = sum(1, 2);
      export const all = { add: sum, total };
      "
    `);
  });

  it("renames an import at its export, but an alias only here", () => {
    const service = create({
      ...files,
      "src/b.ts": `import { add as plus } from "./util";\nplus(1, 2);\n`,
    });
    expect(service.rename("src/a.ts", USE.indexOf("add(1"), "sum").length).toBe(
      3,
    );
    const alias = service.rename("src/b.ts", 40, "more");
    expect(alias.map(({ path }) => path)).toEqual(["src/b.ts"]);
    expect(alias[0].edits).toHaveLength(2);
  });

  it("won't rename what the project doesn't own", () => {
    const service = create({ "a.ts": "console.log(1);\n" });
    expect(service.renameTarget("a.ts", 9)).toHaveProperty("error");
    expect(service.rename("a.ts", 9, "x")).toEqual([]);
  });
});

describe("fixes", () => {
  it("offers an import for an unknown name, and adds all of them at once", () => {
    const text = `add(1, 2);\nless(3);\n`;
    const service = create({
      "src/a.ts": text,
      "src/util.ts": `${UTIL}export const less = (a: number) => a - 1;\n`,
    });
    const [problem] = service.diagnostics("src/a.ts");
    const [fix] = service.fixes(
      "src/a.ts",
      problem.from,
      problem.to,
      problem.code,
    );
    expect(edited(text, fix.edits)).toContain(
      'import { add } from "./util";\n',
    );
    expect(edited(text, service.addMissingImports("src/a.ts"))).toContain(
      'import { add, less } from "./util";\n',
    );
  });

  it("sorts imports and drops the unused ones", () => {
    const text = `import { b } from "./b";\nimport { unused, a } from "./a";\nb(a);\n`;
    const service = create({
      "main.ts": text,
      "a.ts": "export const a = 1;\nexport const unused = 2;\n",
      "b.ts": "export const b = (n: number) => n;\n",
    });
    expect(edited(text, service.organizeImports("main.ts"))).toBe(
      `import { a } from "./a";\nimport { b } from "./b";\nb(a);\n`,
    );
  });
});

it("indents what a fix writes as the file is", () => {
  const text = "class A {\n\tsize = 1;\n}\nnew A().grow();\nexport {};\n";
  const service = create({ "a.ts": text });
  const from = text.indexOf("grow");
  const added = (indent: Indent) =>
    service
      .fixes("a.ts", from, from + 4, 2339, indent)
      .find(({ title }) => title.includes("method"))
      ?.edits.map((edit) => edit.text)
      .join("");
  const tabs = { useTabs: true, size: 4, tabWidth: 4 };
  expect(added(tabs)).toMatch(/\n\tgrow\(\) \{\n\t\tthrow/);
  const spaces = { useTabs: false, size: 4, tabWidth: 4 };
  expect(added(spaces)).toMatch(/\n {4}grow\(\) \{\n {8}throw/);
});

describe("librarySource", () => {
  it("gives the text of the library a definition leads to", () => {
    const service = create({ "src/a.ts": "[1].map(String);\n" });
    const [found] = service.definition("src/a.ts", 5);
    expect(found.external).toBe(true);
    const text = service.librarySource(found.path);
    expect(text?.split("\n")[found.line - 1]).toContain("map");
    // The project's own files aren't libraries.
    expect(service.librarySource("src/a.ts")).toBeNull();
  });
});

/** `|` marks the cursor. */
const at = (marked: string) => {
  const position = marked.indexOf("|");
  return {
    position,
    service: create({ "a.tsx": marked.replace("|", "") }),
  };
};

describe("uses of a symbol in its file", () => {
  const usesOf = (marked: string) => {
    const { service, position } = at(marked);
    return service
      .highlights("a.tsx", position)
      .map(({ from, write }) => `${from}${write ? " write" : ""}`);
  };

  it("keeps to the scope the name belongs to", () => {
    expect(usesOf("let a = 1; { let a| = 2; a; } a = 3;")).toEqual([
      "17 write",
      "24",
    ]);
  });

  it("pairs an element's tags, and leaves keywords alone", () => {
    expect(usesOf("const x = <di|v><b /></div>;")).toEqual(["11", "22"]);
    expect(usesOf("i|f (1) { } else { }")).toEqual([]);
  });
});

describe("parameter hints", () => {
  const CODE = `/**
 * Adds numbers.
 * @param a The first.
 */
function add(a: number, b?: number): number;
function add(all: string[], ...rest: string[]): number;
function add() { return 0; }
`;

  it("knows the call, its parameter and its other forms", () => {
    const { service, position } = at(`${CODE}add(1, |);`);
    const help = service.signatures("a.tsx", position);
    expect(help).toMatchObject({ selected: 0, argument: 1 });
    expect(help?.from).toBe(position - 3);
    expect(
      help?.signatures.map(
        ({ prefix, parameters, separator, suffix }) =>
          prefix +
          parameters.map(({ label }) => label).join(separator) +
          suffix,
      ),
    ).toEqual([
      "add(a: number, b?: number): number",
      "add(all: string[], ...rest: string[]): number",
    ]);
    expect(help?.signatures[0].documentation).toBe("Adds numbers.");
    expect(help?.signatures[0].parameters[0].documentation).toBe("The first.");
  });

  it("picks the form that fits the arguments", () => {
    const { service, position } = at(`${CODE}add([], "a", "b", |);`);
    expect(service.signatures("a.tsx", position)).toMatchObject({
      selected: 1,
      argument: 1,
    });
  });

  it("says nothing outside a call, or for a bracket typed in text", () => {
    const outside = at(`${CODE}add(1);|`);
    expect(outside.service.signatures("a.tsx", outside.position)).toBeNull();
    const text = at(`${CODE}add(1, "(|");`);
    expect(text.service.signatures("a.tsx", text.position, "(")).toBeNull();
    expect(text.service.signatures("a.tsx", text.position)).not.toBeNull();
  });
});
