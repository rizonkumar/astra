"use client";

import { useQuery } from "convex/react";
import { FileTextIcon } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { EmptyState } from "@/components/empty-state";
import { SectionErrorBoundary } from "@/components/section-error-boundary";
import {
  MarkdownDocument,
  MissingImage,
  Picture,
  svgSource,
  type DocumentContext,
  type ProjectImageProps,
} from "@/features/markdown-preview/components/markdown-document";
import { findAnchor } from "@/features/markdown-preview/lib/document";

import { api } from "../../../../convex/_generated/api";
import { SHARED_IMAGE, type SharedEntryId } from "../lib/file-tree";

export interface SharedMarkdownProps {
  token: string;
  content: string;
  /** Path of the file; links and pictures are relative to it. */
  path: string;
  /** A heading to start at. */
  anchor: string | null;
  /** A file of the shared project; null for one that isn't shared. */
  fileAt: (path: string) => SharedEntryId | null;
  onOpen: (path: string, anchor: string | null) => void;
}

const Token = createContext("");

/** A picture of the project, as far as its share link gives it to anyone. */
const SharedPicture = ({ id, ...props }: ProjectImageProps) => {
  const token = useContext(Token);
  const file = useQuery(api.sharing.getSharedFile, { token, fileId: id });
  const [failed, setFailed] = useState(false);
  if (file === undefined) return null;
  let src: string | null = null;
  if (file?.binary) src = SHARED_IMAGE.test(file.name) ? file.url : null;
  else if (file && /\.svg$/i.test(file.name)) src = svgSource(file.content);
  return src && !failed ? (
    <Picture src={src} onError={() => setFailed(true)} {...props} />
  ) : (
    <MissingImage alt={props.alt} />
  );
};

/** A shared Markdown file, rendered. Nothing in it loads from other sites. */
export const SharedMarkdown = ({
  token,
  content,
  path,
  anchor,
  fileAt,
  onOpen,
}: SharedMarkdownProps) => {
  const text = content.replace(/\r\n?/g, "\n");
  const scroller = useRef<HTMLElement>(null);

  const context = useMemo<DocumentContext>(() => {
    const goTo = (name: string) => {
      if (scroller.current) {
        findAnchor(scroller.current, name)?.scrollIntoView();
      }
    };
    return {
      path,
      fileAt,
      PublicImage: SharedPicture,
      follow: (target) => {
        if (target.kind === "anchor") goTo(target.name);
        else if (target.path !== path) onOpen(target.path, target.anchor);
        else if (target.anchor) goTo(target.anchor);
      },
    };
  }, [path, fileAt, onOpen]);

  useEffect(() => {
    if (anchor && scroller.current) {
      findAnchor(scroller.current, anchor)?.scrollIntoView();
    }
  }, [anchor]);

  return (
    <section
      ref={scroller}
      aria-label={`${path} (rendered)`}
      tabIndex={0}
      className="focus-visible:outline-ring h-full overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      {text.trim() ? (
        <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
          <SectionErrorBoundary label="this document" resetKey={text}>
            <Token value={token}>
              <MarkdownDocument text={text} context={context} />
            </Token>
          </SectionErrorBoundary>
        </div>
      ) : (
        <EmptyState icon={FileTextIcon} className="size-full">
          This file is empty.
        </EmptyState>
      )}
    </section>
  );
};
