import { expect, it } from "vitest";

import { plainStyles } from "./plain-styles";

const greys = {
  fill: "#444444",
  text: "#eeeeee",
  line: "#aaaaaa",
  band: "#222222",
};

it("turns colours of a flowchart into greys", () => {
  expect(
    plainStyles(
      "graph TD\n A --> B\n style A fill:#f9f,stroke:#333,stroke-width:4px,color:rgb(1, 2, 3)\n classDef hot fill: red; class B hot\n linkStyle 0 stroke:blue,fill:none",
      greys,
    ),
  ).toBe(
    "graph TD\n A --> B\n style A fill:#444444,stroke:#aaaaaa,stroke-width:4px,color:#eeeeee\n classDef hot fill: #444444; class B hot\n linkStyle 0 stroke:#aaaaaa,fill:none",
  );
});

it("leaves everything else alone", () => {
  const code = "graph TD\n A[fill: red] --> B[style A fill:red]\n rect --> A";
  expect(plainStyles(code, greys)).toBe(code);
});

it("greys the bands of a sequence diagram", () => {
  expect(
    plainStyles(
      "sequenceDiagram\n rect rgb(191, 223, 255)\n A->>B: rect red\n end",
      greys,
    ),
  ).toBe("sequenceDiagram\n rect #222222\n A->>B: rect red\n end");
});
