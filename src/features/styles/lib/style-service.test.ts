import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { classRegions, classTokens } from "./class-regions";
import { findTailwind } from "./style-files";
import { StyleService, toSnippet } from "./style-service";

const theme = readFileSync("node_modules/tailwindcss/theme.css", "utf8");

const APP_CSS = `@import "tailwindcss";
@custom-variant dark (&:is(.dark *));
:root { --brand: #123456; }
.dark { --brand: #abcdef; }
@theme inline { --color-brand: var(--brand); }
@utility tab-4 { tab-size: 4; }
`;

const create = async (css: string | null = APP_CSS) => {
  const service = new StyleService(async () => theme);
  const files = css === null ? [] : [{ path: "src/app.css", text: css }];
  await service.setProject(files, findTailwind(files));
  return service;
};

const names = (path: string, text: string) =>
  classRegions(path, text).flatMap((region) =>
    classTokens(text, region).map(({ name }) => name),
  );

/** `|` marks the cursor. */
const completeAt = async (path: string, marked: string, css?: string) => {
  const position = marked.indexOf("|");
  const service = await create(css);
  return service.completions(path, marked.replace("|", ""), position);
};

describe("finding class names", () => {
  it("reads attributes, helpers and templates in JSX", () => {
    const text = `
const box = cva("p-1", { variants: { size: { "not-a-class": "p-2" } } });
export const A = ({ on, size }: Props) => (
  <div className="p-3 m-1" title="p-4">
    <p className={cn("p-5", on && "p-6", { "p-7": on }, size === "p-8" && "p-9")} />
    <p className={\`p-10 text-\${size} \${on ? "p-11" : ""} p-12\`} contentClassName='p-13' />
  </div>
);`;
    expect(names("a.tsx", text)).toEqual([
      "p-1",
      "p-2",
      "p-3",
      "m-1",
      "p-5",
      "p-6",
      "p-7",
      "p-9",
      "p-10",
      "p-11",
      "p-12",
      "p-13",
    ]);
  });

  it("reads class attributes in HTML and @apply in CSS", () => {
    expect(names("a.html", `<a class="p-1 m-2" id="p-3">x</a>`)).toEqual([
      "p-1",
      "m-2",
    ]);
    expect(
      names("a.css", ".a { /* @apply p-9; */ @apply p-1 m-2; color: red }"),
    ).toEqual(["p-1", "m-2"]);
  });
});

describe("how a project uses Tailwind", () => {
  const pkg = (version: string) => ({
    path: "package.json",
    text: JSON.stringify({ devDependencies: { tailwindcss: version } }),
  });
  it("tells the versions apart", () => {
    expect(findTailwind([])).toBeNull();
    expect(findTailwind([pkg("^4.1.0")])).toBe("css");
    expect(findTailwind([pkg("~3.4.1")])).toBe("config");
    expect(
      findTailwind([{ path: "a.css", text: "@tailwind base;" }, pkg("4")]),
    ).toBe("config");
    expect(
      findTailwind([{ path: "a.css", text: "@import 'tailwindcss';" }]),
    ).toBe("css");
  });
});

describe("problems", () => {
  it("finds mistakes in CSS, and none in Tailwind's own syntax", async () => {
    const service = await create();
    const [problem] = service.problems("a.css", "a {\n  colr: red;\n}");
    expect(problem).toMatchObject({
      message: "Unknown property: 'colr'",
      line: 2,
      column: 3,
    });
    expect(service.problems("a.css", ".a { color: red;")[0].severity).toBe(
      "error",
    );
    expect(service.problems("src/app.css", APP_CSS)).toEqual([]);
    expect(
      service.problems(
        "a.css",
        `.a { margin: --spacing(4); @variant dark { color: --alpha(#fff / 50%); } }
@utility gap-* { gap: --value(integer); }
@layer base { * { @apply border-brand outline-red-500/50; } }`,
      ),
    ).toEqual([]);
  });

  it("points out classes that cancel each other", async () => {
    const service = await create();
    const check = (classes: string) =>
      service
        .problems("a.tsx", `const a = <a className="${classes}" />;`)
        .map(({ message }) => message);
    expect(check("p-2 p-4")).toEqual([
      '"p-2" and "p-4" both set padding, so only one of them applies',
    ]);
    expect(check("dark:hover:p-2 hover:dark:p-4")).toHaveLength(1);
    expect(check("flex flex")).toEqual(['"flex" is here twice']);
    for (const fine of [
      "p-2 px-4",
      "p-2 md:p-4",
      "p-2 p-4!",
      "text-sm leading-4 font-bold text-brand",
      "shadow-md ring-2",
      "translate-x-1 -translate-y-1",
      "space-x-2 mx-2",
      "my-own-class my-other-class",
    ]) {
      expect([fine, check(fine)]).toEqual([fine, []]);
    }
  });

  it("reports an unknown @apply only when it knows every class", async () => {
    const css = ".a { @apply p-2 nope tab-4; }";
    expect((await create()).problems("a.css", css)).toMatchObject([
      { message: 'Tailwind has no class "nope"', severity: "error" },
    ]);
    const withPlugin = await create(`${APP_CSS}@plugin "daisyui";`);
    expect(withPlugin.problems("a.css", css)).toEqual([]);
  });
});

describe("colours", () => {
  it("shows the project's own and Tailwind's", async () => {
    const service = await create();
    const text = `const a = <a className="bg-brand hover:text-red-500/50 from-white p-2 shadow-md text-transparent" />;`;
    expect(
      service
        .colors("a.tsx", text)
        .map(({ from, to, css }) => [text.slice(from, to), css]),
    ).toEqual([
      ["bg-brand", "#123456"],
      [
        "hover:text-red-500/50",
        expect.stringMatching(/^color-mix\(in oklab, oklch\(.+\) 50%, /),
      ],
      ["from-white", "#fff"],
    ]);
  });

  it("reads the visible lines, and leaves out what is written out", async () => {
    const service = await create();
    const text = `<a class="bg-red-500">\n<a class="bg-white bg-[#fff]">\n<a class="bg-black">`;
    const [, second, third] = [...text.matchAll(/^/gm)].map(
      ({ index }) => index,
    );
    expect(
      service
        .colors("a.html", text, [{ from: second, to: third }])
        .map(({ from, to }) => text.slice(from, to)),
    ).toEqual(["bg-white"]);
  });

  it("fills in variables, the light theme's first", async () => {
    const values = [
      "var(--brand)",
      "rgb(from var(--brand) r g b)",
      "var(--nope, red)",
      "var(--nope)",
    ];
    const filled = ["#123456", "rgb(from #123456 r g b)", "red", "var(--nope)"];
    expect((await create()).resolveValues(values)).toEqual(filled);
    const plain = await create(
      ":root { --brand: #123456; } .dark { --brand: #abcdef; }",
    );
    expect(plain.resolveValues(values)).toEqual(filled);
    expect((await create()).resolveValues(["var(--color-red-500)"])[0]).toMatch(
      /^oklch\(/,
    );
  });
});

describe("suggestions", () => {
  it("offers classes, the project's too, with their CSS", async () => {
    const found = await completeAt("a.tsx", `<a className="flex bg-bra|" />`);
    expect(found?.options[0]).toMatchObject({
      label: "bg-brand",
      color: "#123456",
    });
    const padding = await completeAt("a.tsx", `<a className="p-4|" />`);
    expect(padding?.options[0].label).toBe("p-4");
    expect(padding?.options[0].info).toContain("padding: 1rem;");
  });

  it("goes on after a variant, and offers variants", async () => {
    const text = `<a className="dark:hov|" />`;
    const found = await completeAt("a.tsx", text);
    expect(found?.from).toBe(text.indexOf("hov"));
    expect(found?.options[0]).toMatchObject({ label: "hover:", variant: true });
    const after = await completeAt("a.tsx", `<a className="hover:underl|" />`);
    expect(after?.options[0].label).toBe("underline");
    const opacity = await completeAt("a.html", `<a class="bg-brand/2|">`);
    expect(opacity?.options.map(({ label }) => label)).toEqual([
      "bg-brand/20",
      "bg-brand/25",
    ]);
  });

  it("offers properties, values and the project's variables in CSS", async () => {
    const property = await completeAt("a.css", "a { backgr| }");
    expect(property?.options.map(({ label }) => label)).toContain(
      "background-color",
    );
    const value = await completeAt("a.css", "a { display: gr| }");
    expect(value?.options.map(({ label }) => label)).toContain("grid");
    const variable = await completeAt("a.css", "a { color: var(--br|) }");
    expect(variable?.options.map(({ label }) => label)).toContain("--brand");
    const rule = await completeAt("a.css", "@app|");
    expect(rule?.options.map(({ label }) => label)).toContain("@apply");
    const apply = await completeAt("a.css", "a { @apply items-cen|; }");
    expect(apply?.options[0].label).toBe("items-center");
  });

  it("leaves other text alone, and projects without Tailwind", async () => {
    expect(await completeAt("a.tsx", `<a title="fl|" />`)).toBeNull();
    expect(
      await completeAt("a.tsx", `<a className="fl|" />`, "a { color: red }"),
    ).toBeNull();
  });

  it("turns a service's snippets into the editor's", () => {
    expect(toSnippet("color: $0;")).toBe("color: ${};");
    expect(toSnippet("rgb(${1:red}, ${2:green})")).toBe(
      "rgb(${red}, ${green})",
    );
    expect(toSnippet("${1|a,b|}")).toBe("${a}");
  });
});

describe("syntax only Tailwind or CSS modules know", () => {
  it.each([
    '@import "tailwindcss" prefix(tw) source("../src") important;',
    '@import "tailwindcss" theme(static);',
    "a { color: theme(colors.red.500 / 50%); margin: theme(spacing[2.5]); }",
    "@media screen(md) { a { color: red } }",
    '.a { composes: b from "./c.css"; }',
    "a { @apply p-2 /* not-a-class */ m-2; }",
  ])("finds no mistake in %s", async (text) => {
    const service = await create();
    expect(service.problems("src/a.module.css", text)).toEqual([]);
  });

  it("still finds a mistake after it, in the right place", async () => {
    const text = '@import "x.css" source(none);\na { colr: red; }';
    const [problem] = (await create()).problems("a.css", text);
    expect(text.slice(problem.from, problem.to)).toBe("colr");
  });

  it("gives up on stylesheets that import each other", async () => {
    const service = new StyleService(async () => theme);
    await service.setProject(
      [
        { path: "a.css", text: '@import "tailwindcss"; @import "./b.css";' },
        { path: "b.css", text: '@import "./a.css"; @import "./b.css";' },
      ],
      "css",
    );
    expect(service.hover("x.html", '<p class="p-2">', 11)?.code).toContain(
      "padding",
    );
  });
});

describe("suggestions in the middle of something", () => {
  it("replaces the rest of the class", async () => {
    const text = '<p class="fl|ex m-1">';
    expect(await completeAt("a.html", text)).toMatchObject({
      from: 10,
      to: 14,
    });
  });

  it("replaces only a variant with a variant", async () => {
    const found = await completeAt("a.html", '<p class="ho|v:p-2">');
    expect(found).toMatchObject({ from: 10, to: 14 });
    expect(found?.options.every(({ variant }) => variant)).toBe(true);
  });

  it("offers @apply inside a rule", async () => {
    const inside = await completeAt("a.css", "a { @ap| }");
    expect(inside?.options.map(({ label }) => label)).toContain("@apply");
  });
});

describe("what is under the pointer", () => {
  it("shows a class's CSS and a property's meaning", async () => {
    const service = await create();
    const text = `<a className="md:mt-2" />`;
    const found = service.hover("a.tsx", text, text.indexOf("mt-"));
    expect(found?.code).toContain("margin-top: 0.5rem;");
    expect(
      service.hover("a.css", "a { display: grid }", 6)?.text?.length,
    ).toBeGreaterThan(10);
  });

  it("keeps what it knew when a stylesheet doesn't parse", async () => {
    const service = await create();
    await service.setProject(
      [{ path: "src/app.css", text: `${APP_CSS} @theme { --color-x: "` }],
      "css",
    );
    expect(service.colors("a.html", `<a class="bg-brand">`)).toHaveLength(1);
  });
});
