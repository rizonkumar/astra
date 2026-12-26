import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { StyleService } from "@/features/styles/lib/style-service";
import { nextjs } from "@/features/templates/starters/nextjs";
import { staticSite } from "@/features/templates/starters/static";
import type { Starter } from "@/features/templates/starters/types";
import { viteReact } from "@/features/templates/starters/vite-react";

import type { TailwindLookup } from "./classes";
import { hashText } from "./edits";
import type { PageElement, PageRule } from "./page-element";
import { editableText, findTarget, OutOfStep, planChanges } from "./plan";
import { pageElementAt, planAt, readMark } from "./test-page";

const theme = readFileSync("node_modules/tailwindcss/theme.css", "utf8");

const loadTailwind = async (
  css = `@import "tailwindcss"; @theme { --color-brand: #123456; }`,
  setup: "css" | "config" = "css",
): Promise<TailwindLookup> => {
  const service = new StyleService(async () => theme);
  await service.setProject([{ path: "src/app.css", text: css }], setup);
  return {
    describe: async (names) => service.describe(names),
    classFor: async (property, value, rootPx) =>
      service.classFor(property, value, rootPx),
  };
};

const rule = (overrides: Partial<PageRule> = {}): PageRule => ({
  selector: ".card",
  matched: [".card"],
  sets: [],
  important: [],
  conditional: false,
  layered: false,
  count: 1,
  ...overrides,
});

const filesOf = ({ files }: Starter) =>
  new Map(files.map(({ path, content }) => [path, content]));

describe("changing text", () => {
  const change = async (marked: string, shown: string, text: string) => {
    const result = await planAt(marked, { text }, { text: shown });
    return result.text ?? result.plan.refusals[0]?.reason;
  };

  it("changes only the words that differ", async () => {
    const code = `export const App = () => (
  <main>
    <div><h1>Not this</h1></div>
    |<h1 className="x">
      Hello, big world
    </h1>
  </main>
);
`;
    expect(await change(code, "Hello, big world", "Hello, small world")).toBe(
      code.replace("|", "").replace("big", "small"),
    );
  });

  it("escapes what JSX would read as code, and reads it back", async () => {
    expect(
      await change("const A = () => |<p>a</p>;", "a", "a {b} <c> & d"),
    ).toBe("const A = () => <p>a &#123;b&#125; &lt;c&gt; &amp; d</p>;");
    expect(
      await change("const A = () => |<p>a &amp; b</p>;", "a & b", "a & c"),
    ).toBe("const A = () => <p>a &amp; c</p>;");
  });

  it("changes strings and plain templates in braces", async () => {
    expect(
      await change('const A = () => |<p>{"it is"}</p>;', "it is", 'it "was"'),
    ).toBe('const A = () => <p>{"it \\"was\\""}</p>;');
    expect(
      await change("const A = () => |<p>{`one`}</p>;", "one", "${two}`"),
    ).toBe("const A = () => <p>{`\\${two}\\``}</p>;");
  });

  it("keeps line endings, unicode and other elements' places", async () => {
    const code =
      'const a = "日本 👩‍👩‍👧";\r\nexport const A = () => (\r\n  |<p>Grüße 👋 Welt</p>\r\n);\r\n';
    expect(await change(code, "Grüße 👋 Welt", "Grüße 🎉 Welt")).toBe(
      code.replace("|", "").replace("👋", "🎉"),
    );
  });

  it("fills an empty element", async () => {
    expect(await change("const A = () => |<p></p>;", "", "New")).toBe(
      "const A = () => <p>New</p>;",
    );
  });

  it("refuses text the code works out, and says why", async () => {
    for (const code of [
      "const A = ({ name }) => |<p>{name}</p>;",
      "const A = ({ name }) => |<p>Hi {name}</p>;",
      "const A = ({ name }) => |<p>{`Hi ${name}`}</p>;",
      "const A = ({ children }) => |<p>{children}</p>;",
    ]) {
      const { plan } = await planAt(code, { text: "x" }, { text: "Hi Ann" });
      expect(plan.files).toEqual([]);
      expect(plan.refusals).toHaveLength(1);
      expect(plan.refusals[0].reason).toMatch(/comes from the code/);
    }
  });

  it("refuses when the page shows something else than the code", async () => {
    expect(
      await change("const A = () => |<p>Loading</p>;", "Done", "Ready"),
    ).toMatch(/changes this text/);
  });
});

describe("Tailwind classes", () => {
  const change = async (
    marked: string,
    styles: Parameters<typeof planAt>[1]["styles"],
    classes: string[] = [],
  ) => planAt(marked, { styles }, { classes, tailwind: await loadTailwind() });

  it("swaps the class that sets the property and keeps the rest", async () => {
    const { text, plan } = await change(
      'const A = () => |<p className="mt-2 text-sm  font-bold hover:text-lg">a</p>;',
      { "font-size": "18px" },
      ["mt-2", "text-sm", "font-bold", "hover:text-lg"],
    );
    expect(text).toBe(
      'const A = () => <p className="mt-2 text-lg  font-bold hover:text-lg">a</p>;',
    );
    expect(plan.changes[0]).toMatchObject({
      place: "tailwind",
      detail: "text-lg",
    });
    expect(plan.notes[0]).toContain("hover:text-lg");
  });

  it("uses theme names, the spacing scale, and exact values last", async () => {
    const code = 'const A = () => |<p className="flex">a</p>;';
    const added = async (styles: Parameters<typeof change>[1]) =>
      /className="flex (.*?)"/.exec(
        (await change(code, styles, ["flex"])).text!,
      )?.[1];
    expect(await added({ color: "@brand" })).toBe("text-brand");
    expect(await added({ "background-color": "#ff0000" })).toBe("bg-[#ff0000]");
    expect(await added({ "font-weight": "600" })).toBe("font-semibold");
    expect(await added({ "font-size": "17px" })).toBe("text-[17px]");
    expect(await added({ "text-align": "center" })).toBe("text-center");
    expect(await added({ "border-radius": "8px" })).toBe("rounded-lg");
    expect(await added({ "padding-top": "24px" })).toBe("pt-6");
    expect(
      await added({ "padding-left": "24px", "padding-right": "24px" }),
    ).toBe("px-6");
    expect(await added({ "margin-top": "-8px" })).toBe("-mt-2");
  });

  it("doesn't take a text size for a text colour", async () => {
    const { text } = await change(
      'const A = () => |<p className="text-sm text-red-500">a</p>;',
      { color: "@brand" },
      ["text-sm", "text-red-500"],
    );
    expect(text).toContain('"text-sm text-brand"');
  });

  it("overrides one side of a wider class without losing the others", async () => {
    const { text } = await change(
      'const A = () => |<p className="p-4">a</p>;',
      { "padding-top": "24px" },
      ["p-4"],
    );
    expect(text).toContain('className="p-4 pt-6"');
  });

  it("marks a new class important beside one that is", async () => {
    const { text } = await change(
      'const A = () => |<p className="p-4!">a</p>;',
      { "padding-top": "24px" },
      ["p-4!"],
    );
    expect(text).toContain('className="p-4! pt-6!"');
  });

  it("changes the inline style that overrules the classes", async () => {
    const { text } = await change(
      'const A = () => |<p className="p-4" style={{ color: "red" }}>a</p>;',
      { color: "#00ff00", "padding-top": "24px" },
      ["p-4"],
    );
    expect(text).toContain('className="p-4 pt-6" style={{ color: "#00ff00" }}');
  });

  it("changes the plain strings in cn(), clsx() and templates", async () => {
    expect(
      (
        await change(
          'const A = ({ on }) => |<p className={cn("p-2 text-sm", on && "underline")}>a</p>;',
          { "font-size": "18px" },
          ["p-2", "text-sm"],
        )
      ).text,
    ).toContain('cn("p-2 text-lg", on && "underline")');
    expect(
      (
        await change(
          "const A = ({ on }) => |<p className={`p-2 text-sm ${on ? 'underline' : ''}`}>a</p>;",
          { "font-size": "18px" },
          ["p-2", "text-sm"],
        )
      ).text,
    ).toContain("`p-2 text-lg ${on ? 'underline' : ''}`");
  });

  it("refuses when a condition decides the property", async () => {
    const { plan, text } = await change(
      'const A = ({ on }) => |<p className={clsx("p-2", on && "text-sm")}>a</p>;',
      { "font-size": "18px" },
      ["p-2", "text-sm"],
    );
    expect(text).toBeNull();
    expect(plan.refusals[0].reason).toContain("text-sm");
  });

  it("refuses classes that come from props", async () => {
    const { plan, text } = await change(
      "const A = ({ className }) => |<p className={className}>a</p>;",
      { "font-size": "18px" },
      ["p-2"],
    );
    expect(text).toBeNull();
    expect(plan.refusals).toHaveLength(1);
  });

  it("adds className to an element without one, with spread props too", async () => {
    expect(
      (await change("const A = () => |<br />;", { "margin-top": "8px" })).text,
    ).toBe('const A = () => <br className="mt-2" />;');
    expect(
      (await change('const A = () => |<p id="x">a</p>;', { color: "@brand" }))
        .text,
    ).toMatch(
      /<p (?:className="text-brand" id="x"|id="x" className="text-brand")>a<\/p>/,
    );
  });

  it("writes Tailwind 3 classes from its own scales", async () => {
    const tailwind = await loadTailwind("@tailwind utilities;", "config");
    const { text } = await planAt(
      'const A = () => |<p className="flex rounded">a</p>;',
      { styles: { "border-radius": "6px", "padding-top": "52px" } },
      { classes: ["flex", "rounded"], tailwind },
    );
    expect(text).toContain('className="flex rounded-md pt-[52px]"');
  });
});

describe("plain CSS and inline styles", () => {
  const code = 'const A = () => |<p className="card">a</p>;';
  const css =
    ".card {\n  color: red;\n  padding: 4px 8px;\n}\n.other { color: red; }\n";

  it("changes the element's own rule, and only that", async () => {
    const { plan, after, text } = await planAt(
      code,
      { styles: { color: "#00ff00", "padding-top": "12px" } },
      {
        classes: ["card"],
        others: { "src/app.css": css },
        rules: [rule({ sets: ["color", "padding-top"] })],
      },
    );
    expect(text).toBeNull();
    expect(after("src/app.css")).toBe(
      ".card {\n  color: #00ff00;\n  padding: 12px 8px 4px;\n}\n.other { color: red; }\n",
    );
    expect(plan.changes.every(({ place }) => place === "css")).toBe(true);
  });

  it("says when the rule styles more than this element", async () => {
    const { plan } = await planAt(
      code,
      { styles: { color: "#00ff00" } },
      {
        classes: ["card"],
        others: { "src/app.css": css },
        rules: [rule({ sets: ["color"], count: 4 })],
      },
    );
    expect(plan).toMatchObject({ sharedRule: ".card", onPage: 4 });
  });

  it("leaves a rule for everything alone and writes an inline style", async () => {
    const { text, plan } = await planAt(
      "const A = () => |<p>a</p>;",
      { styles: { color: "#00ff00", "font-size": "18px" } },
      {
        others: { "src/app.css": "p { color: red; }" },
        rules: [
          rule({ selector: "p", matched: ["p"], sets: ["color"], count: 9 }),
        ],
      },
    );
    expect(plan.files.map(({ path }) => path)).toEqual(["src/App.tsx"]);
    expect(text).toMatch(
      /style=\{\{ color: "#00ff00", fontSize: (?:18|"18px") \}\}/,
    );
  });

  it("refuses a property that a media query decides", async () => {
    const { plan } = await planAt(
      code,
      { styles: { color: "#00ff00" } },
      {
        classes: ["card"],
        others: { "src/app.css": css },
        rules: [rule({ sets: ["color"], conditional: true })],
      },
    );
    expect(plan.files).toEqual([]);
    expect(plan.refusals[0].reason).toContain("some screens");
  });

  it("changes a CSS module's rule", async () => {
    const { after, plan } = await planAt(
      'import styles from "./App.module.css";\nconst A = () => |<p className={styles.card}>a</p>;',
      { styles: { color: "#00ff00" } },
      { classes: ["_card_x1"], others: { "src/App.module.css": css } },
    );
    expect(after("src/App.module.css")).toContain(".card {\n  color: #00ff00;");
    expect(plan.changes[0].path).toBe("src/App.module.css");
  });

  it("changes an inline style that is there, and writes variables", async () => {
    const { text } = await planAt(
      'const A = () => |<p style={{ color: "red", margin: 4 }}>a</p>;',
      { styles: { color: "@--accent" } },
    );
    expect(text).toContain('style={{ color: "var(--accent)", margin: 4 }}');
  });

  it("changes the inline style where it overrules the element's rule", async () => {
    const options = {
      classes: ["card"],
      others: { "src/app.css": css },
      rules: [rule({ sets: ["color", "padding-top"] })],
    };
    const jsx = await planAt(
      'const A = () => |<p className="card" style={{ padding: 4 }}>a</p>;',
      { styles: { color: "#00ff00", "padding-top": "12px" } },
      options,
    );
    expect(jsx.text).toContain('style={{ padding: "12px 4px 4px" }}');
    expect(jsx.after("src/app.css")).toBe(css.replace("red", "#00ff00"));

    // Only an important rule is stronger than the element's own style.
    const important = await planAt(
      'const A = () => |<p className="card" style={{ color: "red" }}>a</p>;',
      { styles: { color: "#00ff00" } },
      {
        ...options,
        others: { "src/app.css": ".card { color: red !important; }" },
        rules: [rule({ sets: ["color"], important: ["color"] })],
      },
    );
    expect(important.text).toBeNull();
    expect(important.after("src/app.css")).toContain("#00ff00 !important");
  });

  it("changes the CSS module's class that decides the property", async () => {
    const sheet =
      ".button { color: red; padding: 4px; }\n.primary { color: blue; }\n";
    const { after } = await planAt(
      'import s from "./App.module.css";\nimport clsx from "clsx";\nconst A = () => |<p className={clsx(s.button, s.primary)}>a</p>;',
      { styles: { color: "#00ff00", "padding-top": "8px" } },
      { others: { "src/App.module.css": sheet } },
    );
    expect(after("src/App.module.css")).toBe(
      ".button { color: red; padding: 8px 4px 4px; }\n.primary { color: #00ff00; }\n",
    );
  });

  it("refuses an inline style from a variable", async () => {
    const { plan } = await planAt(
      "const A = ({ style }) => |<p style={style}>a</p>;",
      { styles: { color: "#00ff00" } },
    );
    expect(plan.files).toEqual([]);
    expect(plan.refusals).toHaveLength(1);
  });

  it("never writes a value that isn't one", async () => {
    const { plan } = await planAt(code, {
      styles: { color: 'red; } body { background: url("x")' },
    });
    expect(plan.files).toEqual([]);
  });
});

describe("finding the element", () => {
  const files = (text: string, path = "src/App.tsx") => new Map([[path, text]]);
  const find = (marked: string, overrides: Partial<PageElement> = {}) => {
    const { at, text } = readMark(marked);
    return findTarget(
      files(text),
      pageElementAt("src/App.tsx", text, at, overrides),
    );
  };

  it("counts where a shared component is used", () => {
    const { at, text } = readMark(
      "export const Card = () => |<p>a</p>;\nexport const Two = () => <><Card /><Card /></>;",
    );
    const all = files(text, "src/card.tsx").set(
      "src/App.tsx",
      'import { Card } from "./card";\nexport default () => <Card />;',
    );
    expect(
      findTarget(all, pageElementAt("src/card.tsx", text, at)),
    ).toMatchObject({ component: "Card", usages: 3 });
  });

  it.each([
    ["React.lazy", 'const Lazy = React.lazy(() => import("./card"));', 2],
    [
      "a named export",
      'const Lazy = lazy(() =>\n  import(/* webpackChunkName: "c" */ "./card").then((m) => ({ default: m.Card })),\n);',
      2,
    ],
    [
      "next/dynamic",
      'export const Lazy = dynamic(() => import("./card").then((mod) => mod.Card), { ssr: false });',
      2,
    ],
    [
      "another export",
      'const Lazy = lazy(() => import("./card").then(({ Other }) => ({ default: Other })));',
      1,
    ],
    ["another file", 'const Lazy = lazy(() => import("./other/thing"));', 1],
  ])("counts a component loaded lazily: %s", (_, load, usages) => {
    const { at, text } = readMark(
      "export const Card = () => |<p>a</p>;\nexport default Card;",
    );
    const all = files(text, "src/card.tsx").set(
      "src/App.tsx",
      `${load}\nexport default () => <><Lazy /><Lazy /></>;`,
    );
    expect(
      findTarget(all, pageElementAt("src/card.tsx", text, at)).usages,
    ).toBe(usages);
  });

  it("counts a lazy component used from another file", () => {
    const { at, text } = readMark("export default () => |<p>a</p>;");
    const all = files(text, "src/card.tsx")
      .set("src/lazy.ts", 'export const Card = lazy(() => import("./card"));')
      .set("src/a.tsx", 'export default lazy(() => import("./card"));')
      .set(
        "src/App.tsx",
        'import { Card } from "./lazy";\nimport A from "./a";\nexport default () => <><Card /><A /></>;',
      );
    expect(
      findTarget(all, pageElementAt("src/card.tsx", text, at)).usages,
    ).toBe(2);
  });

  it("refuses an item of a list", () => {
    expect(() =>
      find("const A = () => <ul>{items.map((i) => |<li>{i}</li>)}</ul>;"),
    ).toThrow(/list/);
  });

  it("refuses package code, other frameworks and files outside the project", () => {
    const code = "const A = () => |<p>a</p>;";
    expect(() => find(code, { source: { kind: "library" } })).toThrow(
      /package/,
    );
    expect(() => find(code, { source: { kind: "unknown" } })).toThrow(/React/);
    for (const file of [
      "../../etc/passwd",
      "/etc/passwd",
      ".env",
      "node_modules/x/index.js",
      "src/Other.tsx",
    ]) {
      expect(() =>
        find(code, {
          source: { kind: "module", file, line: 1, column: 17, hash: null },
        }),
      ).toThrow();
    }
  });

  it("never takes the page's word for the place", () => {
    const { text } = readMark('const a = "x";\nconst A = () => |<p>a</p>;');
    const at = (line: number, column: number) => () =>
      findTarget(files(text), {
        ...pageElementAt("src/App.tsx", text, text.indexOf("<p>")),
        source: {
          kind: "module",
          file: "src/App.tsx",
          line,
          column,
          hash: hashText(text),
        },
      });
    expect(at(2, 17)).not.toThrow();
    expect(at(2, 18)).toThrow();
    expect(at(1, 1)).toThrow();
    expect(at(99, 1)).toThrow();
  });

  it("waits when the page runs another version of the file", () => {
    const { at, text } = readMark("const A = () => |<p>a</p>;");
    const element = pageElementAt("src/App.tsx", text, at);
    expect(() => findTarget(files(`// new\n${text}`), element)).toThrow(
      OutOfStep,
    );
    expect(() =>
      findTarget(files(text.replaceAll("\n", "\r\n")), element),
    ).not.toThrow();
  });
});

describe("the starter templates", () => {
  it.each([
    ["Vite", viteReact, "src/App.tsx"],
    ["Next.js", nextjs, "app/page.jsx"],
  ])("changes every element of the %s one", async (_name, starter, path) => {
    const files = filesOf(starter);
    const text = files.get(path)!;
    const places = [...text.matchAll(/(?<=^\s*|>)<(\w+)/gm)];
    expect(places.length).toBeGreaterThan(2);
    for (const { index } of places) {
      const element = pageElementAt(path, text, index);
      const target = findTarget(files, element);
      expect(target.at).toBe(index);
      const plan = await planChanges({
        files,
        target,
        element,
        changes: { styles: { "margin-top": { css: "8px" } } },
        tailwind: null,
      });
      expect(plan.refusals).toEqual([]);
      expect(plan.files).toHaveLength(1);
    }
  });

  it("changes the static one: text in the HTML, looks in the CSS", async () => {
    const files = filesOf(staticSite);
    const trail = (tag: string) =>
      ["html", "body", "main", tag].map((name) => ({ tag: name, nth: 0 }));
    const element = (tag: string, overrides: Partial<PageElement>) => ({
      ...pageElementAt("", `<${tag}`, 0),
      source: { kind: "html" as const, trail: trail(tag) },
      ...overrides,
    });
    const title = element("h1", { text: "Hello, web" });
    const target = findTarget(files, title);
    expect(target).toMatchObject({ kind: "html", path: "index.html" });
    expect(editableText(target, title)).toEqual({ text: "Hello, web" });
    const plan = await planChanges({
      files,
      target,
      element: title,
      changes: { text: "Hello, <you>", styles: { color: { css: "#00ff00" } } },
      tailwind: null,
    });
    expect(plan.files[0].after).toMatch(
      /<h1 style="color: #00ff00;?">Hello, &lt;you&gt;<\/h1>/,
    );

    const button = element("button", {
      id: "theme",
      text: "Toggle theme",
      rules: [
        rule({
          selector: "button",
          matched: ["button"],
          sets: ["border-radius", "color", "background-color"],
        }),
      ],
    });
    const change = await planChanges({
      files,
      target: findTarget(files, button),
      element: button,
      changes: { styles: { "border-radius": { css: "12px" } } },
      tailwind: null,
    });
    expect(change.files).toHaveLength(1);
    expect(change.files[0]).toMatchObject({ path: "style.css" });
    expect(change.files[0].after).toBe(
      files
        .get("style.css")!
        .replace("border-radius: 6px", "border-radius: 12px"),
    );
  });

  it("refuses an element a script made or moved in the static one", () => {
    const element = {
      ...pageElementAt("", "<h1", 0),
      tag: "p",
      source: {
        kind: "html" as const,
        trail: ["html", "body", "main", "p"].map((tag, i) => ({
          tag,
          nth: i === 3 ? 5 : 0,
        })),
      },
    };
    expect(() => findTarget(filesOf(staticSite), element)).toThrow(/script/);
  });
});
