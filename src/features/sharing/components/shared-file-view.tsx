"use client";

import { useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";

import { api } from "../../../../convex/_generated/api";
import type { SharedEntryId } from "../lib/file-tree";

const CodeSkeleton = () => (
  <div className="flex flex-col gap-2 p-4" aria-hidden>
    <Skeleton className="h-3 w-2/5" />
    <Skeleton className="h-3 w-3/5" />
    <Skeleton className="h-3 w-1/2" />
    <Skeleton className="h-3 w-4/5" />
  </div>
);

/** CodeMirror loads in its own chunk, after the tree is on screen. */
const ReadOnlyCode = dynamic(
  () => import("./read-only-code").then((module) => module.ReadOnlyCode),
  { ssr: false, loading: CodeSkeleton },
);

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i;

/** A signed URL can expire or fail; say so instead of a broken image. */
const SharedImage = ({ url, name }: { url: string; name: string }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return <Notice>This image couldn&apos;t be loaded.</Notice>;
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- signed Convex storage URL */}
      <img
        src={url}
        alt={name}
        onError={() => setFailed(true)}
        className="max-h-full max-w-full rounded-sm border"
      />
    </div>
  );
};

const Notice = ({ children }: { children: string }) => (
  <p className="text-muted-foreground p-4 text-[13px]">{children}</p>
);

/** One shared file: highlighted read-only code, an image, or a notice. */
export const SharedFileView = ({
  token,
  fileId,
}: {
  token: string;
  fileId: SharedEntryId;
}) => {
  const file = useQuery(api.sharing.getSharedFile, { token, fileId });

  if (file === undefined) return <CodeSkeleton />;
  if (file === null) return <Notice>This file is no longer available.</Notice>;

  if (!file.binary) {
    return <ReadOnlyCode fileName={file.name} content={file.content} />;
  }
  if (file.url && IMAGE.test(file.name)) {
    return <SharedImage key={file.url} url={file.url} name={file.name} />;
  }
  return (
    <Notice>This is a binary file, so it can&apos;t be shown here.</Notice>
  );
};
