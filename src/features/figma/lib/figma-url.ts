/** Reads links to Figma, and says why one can't be used. */

export interface FigmaLink {
  /** The file to read: a branch's own key when the link is to a branch. */
  fileKey: string;
  /** "12:34", as Figma's API writes it. */
  nodeId: string;
}

export type ParsedFigmaLink =
  { ok: true; link: FigmaLink } | { ok: false; reason: string };

const KEY = /^[A-Za-z0-9]{10,128}$/;
/** "1:2", or a layer inside an instance: "I1:2;3:4". */
const NODE_ID = /^I?-?\d+:\d+(?:;-?\d+:\d+)*$/;
const HOSTS = new Set(["figma.com", "www.figma.com"]);

export const COPY_HINT =
  "In Figma, right-click the frame and choose Copy link to selection.";

/** Figma pages that aren't design files, by the first part of the path. */
const OTHER_FILES: Record<string, string> = {
  board:
    "FigJam boards can't be built. Paste a link to a frame in a design file.",
  slides:
    "Figma Slides can't be built. Paste a link to a frame in a design file.",
  deck: "Figma Slides can't be built. Paste a link to a frame in a design file.",
  make: "Figma Make files can't be read. Paste a link to a frame in a design file.",
  site: "Figma Sites can't be read. Paste a link to a frame in a design file.",
  buzz: "Figma Buzz files can't be read. Paste a link to a frame in a design file.",
};

const DESIGN_PAGES = new Set(["design", "file", "proto"]);

export const NOT_A_FIGMA_LINK =
  "Paste a link to a Figma frame, like https://www.figma.com/design/…?node-id=1-2";

/** "1-2", "1%3A2" and "I1-2;3-4" → "1:2" and "I1:2;3:4"; null for anything else. */
export const toNodeId = (value: string | null) => {
  if (!value) return null;
  const id = value
    .trim()
    .split(";")
    .map((part) => part.replace(/^(I?-?\d+)-(-?\d+)$/, "$1:$2"))
    .join(";");
  return id.length <= 200 && NODE_ID.test(id) ? id : null;
};

const toUrl = (text: string) => {
  const trimmed = text.trim();
  try {
    return new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
  } catch {
    return null;
  }
};

/** The frame a Figma link is to, or a plain reason why it can't be used. */
export const parseFigmaLink = (text: string): ParsedFigmaLink => {
  const url = toUrl(text);
  if (!url || !HOSTS.has(url.hostname.toLowerCase())) {
    return { ok: false, reason: NOT_A_FIGMA_LINK };
  }
  const [kind = "", key = "", branch, branchKey] = url.pathname
    .split("/")
    .filter(Boolean);
  const other = Object.hasOwn(OTHER_FILES, kind) ? OTHER_FILES[kind] : null;
  if (other) return { ok: false, reason: other };
  if (!DESIGN_PAGES.has(kind) || !KEY.test(key)) {
    return { ok: false, reason: NOT_A_FIGMA_LINK };
  }
  let fileKey = key;
  if (branch === "branch" && branchKey) {
    if (!KEY.test(branchKey)) return { ok: false, reason: NOT_A_FIGMA_LINK };
    fileKey = branchKey;
  }
  const raw = url.searchParams.get("node-id");
  if (!raw) {
    return {
      ok: false,
      reason: `This link is to the whole file, not a frame. ${COPY_HINT}`,
    };
  }
  const nodeId = toNodeId(raw);
  // "0:1" is the file's first page, which is what Figma links to when nothing
  // is selected.
  if (nodeId === "0:0" || nodeId === "0:1") {
    return {
      ok: false,
      reason: `This link is to a whole page, not a frame. ${COPY_HINT}`,
    };
  }
  return nodeId
    ? { ok: true, link: { fileKey, nodeId } }
    : { ok: false, reason: `This link doesn't name a frame. ${COPY_HINT}` };
};

const LINK_IN_TEXT = /https?:\/\/(?:www\.)?figma\.com\/[^\s<>"'`]+/gi;
/** The pages worth a chip; a link to figma.com/pricing is only a link. */
const FILE_PAGE = new RegExp(
  `^/(?:${[...DESIGN_PAGES, ...Object.keys(OTHER_FILES)].join("|")})/`,
);

/** Links to Figma files in a text, without repeats or trailing punctuation. */
export const findFigmaLinks = (text: string) => [
  ...new Set(
    (text.match(LINK_IN_TEXT) ?? [])
      .map((link) => link.replace(/[).,;:!?\]}*]+$/, ""))
      .filter((link) => {
        const url = toUrl(link);
        return url !== null && FILE_PAGE.test(url.pathname);
      }),
  ),
];

/** One frame's identity, for finding it twice. */
export const frameKey = ({ fileKey, nodeId }: FigmaLink) =>
  `${fileKey}/${nodeId}`;
