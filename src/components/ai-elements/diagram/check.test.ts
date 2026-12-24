import { describe, expect, it } from "vitest";

import { describeDiagram, MAX_DIAGRAM_LINES, refusal } from "./check";

const SITE = "https://example.com/a.png";

describe("refusal", () => {
  it.each([
    ["a flowchart", "graph TD\n  A[Start] --> B{Ready?}\n  B -->|a < b| C"],
    ["line breaks and bold", "graph TD\n  A[One<br/>two <b>three</b>]"],
    [
      "names that look like CSS",
      "graph TD\n  url(URL) --> src(Source)\n  image(Upload) --> url(Address)",
    ],
    ["a node called details", "graph TD\n  details[Details] --> properties"],
    ["plain styles", "graph TD\n  A\n  style A fill:#333,stroke:#fff"],
    ["shapes", 'graph TD\n  A@{ shape: cyl, label: "Data" }'],
    ["generics", "classDiagram\n  class List~T~\n  <<interface>> List"],
    ["a clickable node", `graph TD\n  A\n  click A "${SITE}"`],
    ["a directive", '%%{init: {"theme": "dark"}}%%\ngraph TD\n  A'],
    ["windows line ends", "graph TD\r\n  A --> B\r\n"],
  ])("draws %s", (_, code) => {
    expect(refusal(code)).toBeNull();
  });

  it.each([
    ["an image shape", `graph TD\n  A@{ img: "${SITE}" }`],
    ["a quoted key", `graph TD\n  A@{ "img": "${SITE}" }`],
    ["an escaped key", `graph TD\n  A@{ "\\x69mg": "${SITE}" }`],
    ["an <img>", `graph TD\n  A["<img src='${SITE}'>"]`],
    ["an <img> as entities", `graph TD\n  A["#60;img src='${SITE}'>"]`],
    ["a letter as an entity", `graph TD\n  A["<i#109;g src='${SITE}'>"]`],
    ["an SVG image", `graph TD\n  A["<image/href='${SITE}'>"]`],
    ["a style attribute", `graph TD\n  A["<b style='x:y'>b</b>"]`],
    ["url() in a style", `graph TD\n  A\n  style A fill:url(${SITE})`],
    ["url() without a scheme", "graph TD\n  A\n  classDef a fill:url( x )"],
    ["a CSS escape", "graph TD\n  A\n  style A fill:u\\72l(x)"],
    ["image-set", "graph TD\n  A\n  linkStyle 0 fill:image-set('x' 1x)"],
    ["url() in settings", `%%{init: {"x": "url(${SITE})"}}%%\ngraph TD\n A`],
    ["escaped settings", '---\nconfig:\n  x: "ur\\x6c(a)"\n---\ngraph TD\n A'],
    ["a word split by settings", "graph TD\n  A[<im%%{init: {}}%%g src=x>]"],
    [
      "an actor's icon",
      `sequenceDiagram\n  participant A\n  properties A: {"icon": "${SITE}"}`,
    ],
    ["an actor's details", "sequenceDiagram\n  participant A; details A: x"],
  ])("refuses %s", (_, code) => {
    expect(refusal(code)).toBe("outside");
  });

  it("refuses what is too long", () => {
    expect(refusal("graph TD\n" + "A-->B\n".repeat(MAX_DIAGRAM_LINES))).toBe(
      "size",
    );
    expect(refusal("graph TD\nA[" + "x".repeat(20_000) + "]")).toBe("size");
  });
});

describe("describeDiagram", () => {
  it("names the kind", () => {
    expect(describeDiagram("graph TD\n A")).toEqual({
      kind: "Flowchart",
      title: null,
      description: null,
    });
    expect(
      describeDiagram("%%{init: {}}%%\n%% note\nstateDiagram-v2\n a").kind,
    ).toBe("State diagram");
    expect(describeDiagram("something").kind).toBe("Diagram");
  });

  it("reads the title and the description", () => {
    expect(
      describeDiagram('---\ntitle: "Sign in"\n---\nsequenceDiagram\n A->>B: x'),
    ).toMatchObject({ kind: "Sequence diagram", title: "Sign in" });
    expect(
      describeDiagram(
        "graph TD\n accTitle: How it runs\n accDescr: Three steps\n A",
      ),
    ).toMatchObject({ title: "How it runs", description: "Three steps" });
  });
});
