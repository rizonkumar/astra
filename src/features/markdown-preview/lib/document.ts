/** The parts of an HTML or Markdown tree node that are used. */
interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  position?: { start: { line: number } };
  children?: HtmlNode[];
}

export const isMarkdownFile = (name: string) =>
  /\.(?:md|mdx|markdown)$/i.test(name);

/** Blanks out YAML front matter, keeping every line's number. */
export const withoutFrontMatter = (text: string) =>
  text.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?=\n|$)/, (matter) =>
    matter.replace(/[^\n]+/g, ""),
  );

/** GitHub's heading links: "What's new?" → "whats-new". */
export const slugOf = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");

const textOf = (node: HtmlNode): string =>
  node.value ?? (node.children ?? []).map(textOf).join("");

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&amp;": "&",
};

/** The words in a piece of HTML, with its pictures as their description. */
const textOfHtml = (html: string) =>
  html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .replace(/<img\b[^<>]*>/gi, (tag) => {
      const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      const text = alt?.[1] ?? alt?.[2];
      return text ? `(Image: ${text})` : "(Image)";
    })
    .replace(/<\/?(?:br|p|div|h[1-6]|li|t[dhr]|summary)\b[^<>]*>/gi, " ")
    .replace(/<[^<>]*>/g, "")
    .replace(/&(?:nbsp|lt|gt|quot|amp);/g, (entity) => ENTITIES[entity]);

/** Where HTML stands as a block of its own. */
const HOLDS_BLOCKS = new Set(["root", "blockquote", "listItem"]);

/**
 * Replaces the HTML written in a document by its text. Runs on the Markdown
 * tree: Streamdown shows what HTML is left there as source.
 */
export const htmlAsText = () => (tree: HtmlNode) => {
  const visit = (node: HtmlNode) => {
    node.children = node.children?.flatMap((child): HtmlNode[] => {
      if (child.type !== "html") {
        visit(child);
        return [child];
      }
      const value = textOfHtml(child.value ?? "");
      const text = { type: "text", value };
      if (!HOLDS_BLOCKS.has(node.type)) return [text];
      if (!value.trim()) return [];
      const { position } = child;
      return [{ type: "paragraph", position, children: [text] }];
    });
  };
  visit(tree);
};

const ALIGN = /^(?:left|center|right)$/;
const HEADING = /^h[1-6]$/;

/**
 * Marks each block with the source line it starts on, to scroll along with
 * the source, and each heading with the name links use for it. Runs on
 * sanitized HTML.
 */
export const markBlocks = () => (tree: HtmlNode) => {
  const taken = new Map<string, number>();
  const visit = (node: HtmlNode, top: boolean) => {
    if (node.type === "element") {
      const line = node.position?.start.line;
      if (top && line) node.properties = { ...node.properties, dataLine: line };
      // How HTML in READMEs centres logos and badges.
      const align = node.properties?.align;
      if (typeof align === "string" && ALIGN.test(align)) {
        node.properties = { ...node.properties, style: `text-align:${align}` };
      }
      if (HEADING.test(node.tagName ?? "")) {
        const slug = slugOf(textOf(node));
        const count = taken.get(slug) ?? 0;
        taken.set(slug, count + 1);
        node.properties = {
          ...node.properties,
          dataAnchor: count ? `${slug}-${count}` : slug,
        };
      }
    }
    // Lists are one long block: their items keep the place instead.
    const inside = top && (node.tagName === "ul" || node.tagName === "ol");
    node.children?.forEach((child) =>
      visit(child, node.type === "root" || inside),
    );
  };
  visit(tree, false);
};

export type LinkTarget =
  | { kind: "external"; href: string }
  | { kind: "anchor"; name: string }
  | { kind: "file"; path: string; anchor: string | null };

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Where a link or image in the file at `from` leads; null when nowhere. */
export const resolveLink = (
  href: string | undefined,
  from: string,
): LinkTarget | null => {
  if (!href) return null;
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) {
    return /^(?:https?:|mailto:|\/\/)/i.test(href)
      ? { kind: "external", href }
      : null;
  }
  const [target, anchor] = href.split("#", 2);
  if (!target) return anchor ? { kind: "anchor", name: decode(anchor) } : null;
  const clean = decode(target.split("?", 1)[0]);
  // A path from the root is the repository's root, as on GitHub.
  const parts = clean.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of clean.split("/")) {
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return {
    kind: "file",
    path: parts.join("/"),
    anchor: anchor ? decode(anchor) : null,
  };
};

/** The heading, or element named in HTML, that a `#name` link leads to. */
export const findAnchor = (root: HTMLElement, name: string) => {
  const wanted = name.toLowerCase();
  return (
    [...root.querySelectorAll<HTMLElement>("[data-anchor], [id], [name]")].find(
      (element) =>
        element.dataset.anchor === wanted ||
        // The sanitizer prefixes ids written in HTML.
        element.id === `user-content-${name}` ||
        element.getAttribute("name") === `user-content-${name}`,
    ) ?? null
  );
};

export interface BlockPosition {
  line: number;
  top: number;
}

/** How far down the preview a source line is, between the blocks around it. */
export const offsetOfLine = (
  blocks: BlockPosition[],
  line: number,
  end: BlockPosition,
) => {
  let before: BlockPosition = { line: 1, top: 0 };
  let after = end;
  for (const block of blocks) {
    if (block.line > line) {
      after = block;
      break;
    }
    before = block;
  }
  if (after.line <= before.line) return before.top;
  const share = Math.min((line - before.line) / (after.line - before.line), 1);
  return before.top + (after.top - before.top) * share;
};
