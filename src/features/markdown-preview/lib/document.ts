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

/** Tags a public page shows; of any other only what is in it. */
const PUBLIC_TAGS = new Set(
  (
    "a b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img input ins kbd li ol p pre " +
    "q rp rt ruby s samp section span strike strong sub summary sup table tbody td tfoot th thead tr tt ul var"
  ).split(" "),
);
/** What the parser writes itself: languages, task lists and footnotes. */
const PUBLIC_ATTRIBUTES = ["align", "className", "id"];
const PUBLIC_TAG_ATTRIBUTES: Record<string, string[]> = {
  a: ["href", "name", "dataFootnoteRef", "dataFootnoteBackref"],
  code: ["metastring"],
  details: ["open"],
  img: ["src", "alt", "width", "height"],
  input: ["type", "checked", "disabled"],
  ol: ["start"],
  section: ["dataFootnotes"],
  td: ["colSpan", "rowSpan", "width"],
  th: ["colSpan", "rowSpan", "width"],
};

/**
 * Leaves only what is listed here of a document's HTML, so that a public page
 * loads nothing by itself: pictures are the only thing with a source, and
 * `DocumentImage` decides about those. Runs on sanitized HTML, whose ids have
 * a prefix that nothing else on the page uses.
 */
export const publicHtml = () => (tree: HtmlNode) => {
  const allowed = (node: HtmlNode): HtmlNode[] => {
    if (node.type === "text") return [node];
    if (node.type !== "element") return [];
    const children = node.children?.flatMap(allowed) ?? [];
    const tag = node.tagName ?? "";
    if (!PUBLIC_TAGS.has(tag)) return children;
    const names = [...PUBLIC_ATTRIBUTES, ...(PUBLIC_TAG_ATTRIBUTES[tag] ?? [])];
    const properties = Object.fromEntries(
      Object.entries(node.properties ?? {}).filter(([name]) =>
        names.includes(name),
      ),
    );
    return [{ ...node, properties, children }];
  };
  tree.children = tree.children?.flatMap(allowed);
};

/** HTML whose content is never text to read. */
const HIDDEN_HTML = /<(style|script)(?=[\s/>])/gi;

/** The hidden tag that is still open at the end of `html`, if any. */
const openedIn = (html: string) => {
  let from = 0;
  for (;;) {
    HIDDEN_HTML.lastIndex = from;
    const start = HIDDEN_HTML.exec(html);
    if (!start) return null;
    const tag = start[1].toLowerCase();
    const length = html.slice(start.index).search(new RegExp(`</${tag}`, "i"));
    if (length === -1) return { tag, at: start.index };
    from = start.index + length + 1;
  }
};

/**
 * Drops `<style>` and `<script>` written inside a paragraph, up to their end
 * tag or else the paragraph's end. Markdown reads what is in them as text and
 * turns an address there into a link, which ends the tag early for the HTML
 * parser: the rest would then show as text. Runs before HTML is parsed.
 */
export const dropHiddenHtml = () => (tree: HtmlNode) => {
  const visit = (node: HtmlNode) => {
    if (!node.children) return;
    let open: string | null = null;
    const kept: HtmlNode[] = [];
    for (const child of node.children) {
      let html = child.type === "raw" ? (child.value ?? "") : null;
      if (open) {
        const end = html?.search(new RegExp(`</${open}`, "i")) ?? -1;
        if (html === null || end === -1) continue;
        open = null;
        html = html.slice(end).replace(/^[^>]*>?/, "");
      }
      if (html === null) {
        visit(child);
        kept.push(child);
        continue;
      }
      const start = openedIn(html);
      if (start) {
        open = start.tag;
        html = html.slice(0, start.at);
      }
      if (html) kept.push({ ...child, value: html });
    }
    node.children = kept;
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
      // The older way to name a place in the page.
      const { id, name, ...rest } = node.properties ?? {};
      if (node.tagName === "a" && name) {
        node.properties = { ...rest, id: id ?? name };
      }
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
const findAnchor = (root: HTMLElement, name: string) => {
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

/** Room left above the place a link leads to. */
const ANCHOR_MARGIN = 12;

/**
 * Scrolls the document, and only it, to where a `#name` link leads:
 * `scrollIntoView` would move the page around it as well.
 */
export const scrollToAnchor = (root: HTMLElement | null, name: string) => {
  const place = root && findAnchor(root, name);
  if (!place) return;
  root.scrollTop +=
    place.getBoundingClientRect().top -
    root.getBoundingClientRect().top -
    ANCHOR_MARGIN;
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
