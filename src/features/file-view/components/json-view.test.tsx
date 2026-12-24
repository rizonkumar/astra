import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { Id } from "../../../../convex/_generated/dataModel";
import { JsonView } from "./json-view";

const render = (saved: string) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <JsonView fileId={"f" as Id<"files">} name="a.json" saved={saved} />
    </TooltipProvider>,
  );

it("is a tree with levels, places and one stop for the keyboard", () => {
  const html = render('{\n  "scripts": { "dev": "next" },\n  "list": []\n}');
  expect(html).toContain('role="tree"');
  expect(html.match(/role="treeitem"/g)).toHaveLength(4);
  expect(html).toContain('aria-label="scripts: object, 1 key, line 2"');
  expect(html).toMatch(
    /aria-level="3" aria-posinset="1" aria-setsize="1"[^>]*aria-label="dev: next, line 2"/,
  );
  expect(html.match(/tabindex="0"/gi)).toHaveLength(1);
  const active = /aria-activedescendant="([^"]+)"/.exec(html)?.[1];
  expect(html).toContain(`id="${active}" role="treeitem" aria-level="1"`);
});

it("draws only the rows in view of a big file, folded at first", () => {
  const rows = Array.from({ length: 5_000 }, (_, id) => ({ id }));
  const html = render(JSON.stringify({ rows, other: 1 }));
  expect(html.match(/role="treeitem"/g)!.length).toBeLessThan(80);
  expect(html).toContain("5,000 items");
});

it("names the line when there is no tree to show yet", () => {
  const html = render('{\n  "a": \n}');
  expect(html).toContain("can&#x27;t be read");
  expect(html).toContain("Go to line 3");
  expect(render("  ")).toContain("This file is empty");
});
