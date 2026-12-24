/**
 * Diagrams follow the theme in grey, also where the text asks for colours: a
 * pastel fill would leave light text on a light ground in a dark theme. What
 * was coloured keeps standing out, as a stronger grey.
 */

interface Greys {
  fill: string;
  text: string;
  line: string;
  /** Behind a part of a sequence diagram. */
  band: string;
}

const STATEMENT = /(^|[;\n])([ \t]*(?:style|classDef|linkStyle)\b[^;\n]*)/gi;
/** "rgb(1, 2, 3)" or "#fff"; "none" and "transparent" stay. */
const DECLARATION =
  /\b(fill|stroke|color)(\s*:\s*)(?!\s*(?:none|transparent)\b)(?:[\w-]+\([^)]*\)|[^,;\n(]+)/gi;
const BAND = /(^|\n)([ \t]*rect[ \t]+)[^\n]+/gi;

export const plainStyles = (code: string, greys: Greys) => {
  const styled = code.replace(
    STATEMENT,
    (_, before: string, statement: string) =>
      before +
      statement.replace(
        DECLARATION,
        (declaration: string, property: string, colon: string, at: number) => {
          // "stop-color:" and the like are not ours.
          if (statement[at - 1] === "-") return declaration;
          const name = property.toLowerCase();
          const grey =
            name === "fill"
              ? greys.fill
              : name === "color"
                ? greys.text
                : greys.line;
          return property + colon + grey;
        },
      ),
  );
  return /sequenceDiagram/.test(styled)
    ? styled.replace(
        BAND,
        (_, before: string, rect: string) => before + rect + greys.band,
      )
    : styled;
};

/** Kinds that bring colours of their own, which no setting reaches. */
export const bringsColors = (code: string) =>
  /^\s*(?:C4\w+|journey|sankey|treemap|radar|architecture|box\s)/m.test(code);
