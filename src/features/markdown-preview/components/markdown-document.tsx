"use client";

import { ImageOffIcon } from "lucide-react";
import {
  createContext,
  memo,
  useContext,
  type ComponentProps,
  type ComponentType,
} from "react";
import {
  defaultRehypePlugins,
  Streamdown,
  type Components,
  type ExtraProps,
} from "streamdown";

import {
  markdownComponents,
  markdownStyles,
} from "@/components/ai-elements/markdown-renderer";
import { markMath } from "@/components/ai-elements/math/mark-math";
import { useFile, useFileUrl } from "@/features/projects/hooks/use-files";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  dropHiddenHtml,
  markBlocks,
  publicHtml,
  resolveLink,
  withoutFrontMatter,
  type LinkTarget,
} from "../lib/document";

export interface DocumentContext {
  /** Path of the file shown; links and images are relative to it. */
  path: string;
  fileAt: (path: string) => Id<"files"> | null;
  follow: (target: Exclude<LinkTarget, { kind: "external" }>) => void;
  /**
   * How a picture of the project shows on a public page. With it nothing
   * loads from other sites.
   */
  PublicImage?: ComponentType<ProjectImageProps>;
}

export type ImageProps = Pick<
  ComponentProps<"img">,
  "alt" | "width" | "height"
>;
export type ProjectImageProps = ImageProps & { id: Id<"files"> };

const Context = createContext<DocumentContext | null>(null);

const LINK =
  "text-foreground decoration-muted-foreground/60 hover:decoration-foreground focus-visible:outline-ring rounded-xs underline underline-offset-2 focus-visible:outline-2";

const DocumentLink = ({ href, id, children }: ComponentProps<"a">) => {
  const context = useContext(Context);
  // Not a link but a place that `#name` links lead to.
  if (!href && id) return <span id={id}>{children}</span>;
  const target = context && resolveLink(href, context.path);
  if (
    !context ||
    !target ||
    (target.kind === "file" && !context.fileAt(target.path))
  ) {
    return (
      <span
        id={id}
        title={href ? `${href} isn't in this project` : undefined}
        className="decoration-muted-foreground/60 underline decoration-dotted underline-offset-2"
      >
        {children}
      </span>
    );
  }
  if (target.kind === "external") {
    return (
      <a
        id={id}
        href={target.href}
        target="_blank"
        rel="noreferrer noopener"
        title={target.href}
        className={LINK}
      >
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <a
      id={id}
      href={href}
      title={target.kind === "file" ? target.path : undefined}
      className={LINK}
      onClick={(event) => {
        event.preventDefault();
        context.follow(target);
      }}
    >
      {children}
    </a>
  );
};

export const MissingImage = ({ alt }: { alt?: string }) => (
  <span className="border-border text-muted-foreground inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-xs">
    <ImageOffIcon aria-hidden className="size-3.5 shrink-0" />
    {alt || "Image not found"}
  </span>
);

/** What a picture of another site says, for a page that doesn't load it. */
const UnloadedImage = ({ alt }: { alt?: string }) => (
  <span
    title="Pictures from other sites aren't loaded here"
    className="border-border text-muted-foreground [a:hover>&]:text-foreground inline-block max-w-full truncate rounded-sm border px-1.5 py-0.5 align-middle text-xs"
  >
    {alt || "Image"}
  </span>
);

export const Picture = ({
  src,
  ...props
}: ImageProps & { src: string; onError?: () => void }) => (
  // A document's images come from anywhere and in any size.
  // eslint-disable-next-line @next/next/no-img-element
  <img
    {...props}
    src={src}
    alt={props.alt ?? ""}
    loading="lazy"
    referrerPolicy="no-referrer"
    className="inline-block h-auto max-w-full rounded-sm"
  />
);

/** An SVG's text as an image's source: there it can't run or load anything. */
export const svgSource = (text: string) =>
  `data:image/svg+xml,${encodeURIComponent(text)}`;

/** An image stored in the project. */
const ProjectImage = ({ id, ...props }: ProjectImageProps) => {
  const file = useFile(id);
  const url = useFileUrl(file?.storageId ? id : null);
  if (file === undefined || (file?.storageId && url === undefined)) return null;
  // An SVG is a text file here.
  const src = file?.storageId
    ? url
    : file && /\.svg$/i.test(file.name)
      ? svgSource(file.content ?? "")
      : null;
  return src ? <Picture src={src} {...props} /> : <MissingImage {...props} />;
};

const DocumentImage = ({ src, alt, width, height }: ComponentProps<"img">) => {
  const context = useContext(Context);
  const target =
    typeof src === "string" && context ? resolveLink(src, context.path) : null;
  const props = { alt, width, height };
  const PublicImage = context?.PublicImage;
  if (target?.kind === "external") {
    // Loading it would tell its server who reads.
    if (PublicImage) return <UnloadedImage alt={alt} />;
    return <Picture src={target.href} {...props} />;
  }
  const id = target?.kind === "file" ? context?.fileAt(target.path) : null;
  if (!id) return <MissingImage alt={alt} />;
  return PublicImage ? (
    <PublicImage id={id} {...props} />
  ) : (
    <ProjectImage id={id} {...props} />
  );
};

const lineOf = (node: ExtraProps["node"]) => {
  const line = node?.properties?.dataLine;
  return typeof line === "number" ? line : undefined;
};

/** Module-level so Streamdown's memo comparator sees stable references. */
const components: Components = {
  ...markdownComponents,
  a: ({ href, id, children }) => (
    <DocumentLink href={href} id={id}>
      {children}
    </DocumentLink>
  ),
  img: ({ src, alt, width, height }) => (
    <DocumentImage src={src} alt={alt} width={width} height={height} />
  ),
  // Streamdown's own drops the paragraph around an image, and frames a table
  // for its copy buttons, which are off here.
  p: ({ children, node, style }) => (
    <p data-line={lineOf(node)} style={style}>
      {children}
    </p>
  ),
  table: ({ children, node }) => (
    <div data-line={lineOf(node)} className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
};
const LINK_SAFETY = { enabled: false } as const;
/** HTML in the document shows, but only the harmless kind, as on GitHub. */
const rehypePlugins = [
  defaultRehypePlugins.raw,
  defaultRehypePlugins.sanitize,
  markBlocks,
];
/** As above, but what is in these isn't shown as text either. */
const strictSanitize = (): typeof defaultRehypePlugins.sanitize => {
  const plugin = defaultRehypePlugins.sanitize;
  if (!Array.isArray(plugin)) return plugin;
  const [sanitize, schema] = plugin;
  const strip = ["script", "style", "svg", "video", "audio"];
  return [sanitize, { ...(schema as object), strip }];
};
const publicRehypePlugins = [
  dropHiddenHtml,
  defaultRehypePlugins.raw,
  strictSanitize(),
  publicHtml,
  markBlocks,
];

/** A Markdown file as GitHub would show it. */
export const MarkdownDocument = memo(
  ({ text, context }: { text: string; context: DocumentContext }) => (
    <Context value={context}>
      <Streamdown
        mode="static"
        parseIncompleteMarkdown={false}
        controls={false}
        linkSafety={LINK_SAFETY}
        components={components}
        rehypePlugins={
          context.PublicImage ? publicRehypePlugins : rehypePlugins
        }
        className={cn(
          markdownStyles,
          "text-sm [&_h1]:text-2xl [&_h1]:tracking-tight [&_h2]:mt-7 [&_h2]:text-lg [&_h2]:tracking-tight [&_h3]:mt-5 [&_h3]:text-[15px] [&_table]:text-[13px] [&_td_code]:whitespace-nowrap",
          "[&_h1:first-child]:mt-0 [&_summary]:cursor-pointer [&_summary]:font-medium",
          "[&_input]:mr-1.5 [&_input]:align-middle [&_li:has(>input)]:-ml-5 [&_li:has(>input)]:list-none",
        )}
      >
        {markMath(withoutFrontMatter(text), { keepLines: true })}
      </Streamdown>
    </Context>
  ),
);
MarkdownDocument.displayName = "MarkdownDocument";
