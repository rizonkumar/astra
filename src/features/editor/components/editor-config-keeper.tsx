"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  branchFileKey,
  useEditorBranch,
  useEditorBranchPath,
} from "@/features/branches/store/use-editor-branch";
import { useBranchLayer } from "@/features/preview/hooks/use-branch-layer";
import type { BranchLayerRow } from "@/features/preview/lib/branch-workspace";
import {
  useFile,
  useFilePath,
  useFolderContents,
} from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useEditor } from "../hooks/use-editor";
import { EDITORCONFIG_NAME, readEditorConfigs } from "../lib/editorconfig";
import { useFileStyleStore } from "../store/use-file-style";

/** What main has at each folder's .editorconfig: null for no such file. */
type Found = Record<string, string | null>;

/**
 * Finds the .editorconfig of one folder and of those below it on the way to a
 * file. Only these folders are read, so a large project costs no more.
 */
const Folder = ({
  projectId,
  id,
  path,
  below,
  ids,
  onFound,
}: {
  projectId: Id<"projects">;
  /** Undefined for the project's root. */
  id: Id<"files"> | undefined;
  /** "" or "packages/ui/". */
  path: string;
  /** Names of the folders between this one and the file. */
  below: string[];
  /** Their ids, when they are known already. */
  ids: Id<"files">[];
  onFound: (path: string, content: string | null) => void;
}) => {
  const entries = useFolderContents({ projectId, parentId: id });
  const configId = entries?.find(
    ({ name, type }) => name === EDITORCONFIG_NAME && type === "file",
  )?._id;
  const config = useFile(configId ?? null);
  const isLoading = !entries || (configId && config === undefined);
  const content = isLoading ? undefined : (config?.content ?? null);
  useEffect(() => {
    if (content !== undefined) onFound(path, content);
  }, [content, path, onFound]);

  const [next, ...rest] = below;
  const nextId =
    ids[0] ??
    entries?.find(({ name, type }) => name === next && type === "folder")?._id;
  const nextPath = `${path}${next}/`;
  // Only the branch has the folders from here on.
  const isMissing = next !== undefined && !nextId && entries !== undefined;
  useEffect(() => {
    if (!isMissing) return;
    let folder = nextPath;
    onFound(folder, null);
    for (const name of rest) onFound((folder += `${name}/`), null);
  });

  if (next === undefined || !nextId) return null;
  return (
    <Folder
      key={nextId}
      projectId={projectId}
      id={nextId}
      path={nextPath}
      below={rest}
      ids={ids.slice(1)}
      onFound={onFound}
    />
  );
};

/** Keeps the rules of one open file current. */
const Rules = ({
  projectId,
  fileId,
  path,
  ids,
  layer,
}: {
  projectId: Id<"projects">;
  fileId: Id<"files">;
  path: string;
  ids: Id<"files">[];
  /** The viewed branch's own files, over main's. */
  layer: BranchLayerRow[];
}) => {
  const [found, setFound] = useState<Found>({});
  const onFound = useCallback(
    (folder: string, content: string | null) =>
      setFound((known) =>
        known[folder] === content ? known : { ...known, [folder]: content },
      ),
    [],
  );
  const names = useMemo(() => path.split("/").slice(0, -1), [path]);

  const style = useMemo(() => {
    const files = [];
    let folder = "";
    for (const name of ["", ...names]) {
      if (name) folder += `${name}/`;
      const config = `${folder}${EDITORCONFIG_NAME}`;
      const row = layer.find((entry) => entry.path === config);
      const content = row
        ? row.kind === "file"
          ? (row.content ?? null)
          : null
        : found[folder];
      if (content === undefined) return null;
      if (content !== null) files.push({ path: config, content });
    }
    return readEditorConfigs(files)(path);
  }, [found, names, path, layer]);

  useEffect(() => {
    if (style) useFileStyleStore.getState().setStyle(fileId, style);
  }, [fileId, style]);

  return (
    <Folder
      projectId={projectId}
      id={undefined}
      path=""
      below={names}
      ids={ids}
      onFound={onFound}
    />
  );
};

const FileRules = ({
  fileId,
  ...props
}: {
  projectId: Id<"projects">;
  fileId: Id<"files">;
  layer: BranchLayerRow[];
}) => {
  const chain = useFilePath(fileId);
  if (!chain?.length) return null;
  const path = chain.map(({ name }) => name).join("/");
  return (
    <Rules
      key={path}
      fileId={fileId}
      path={path}
      ids={chain.slice(0, -1).map(({ _id }) => _id)}
      {...props}
    />
  );
};

const MAIN: BranchLayerRow[] = [];

/**
 * Reads the .editorconfig files above each file that shows in an editor, as
 * the viewed branch has them, for the editor, the status bar and saving.
 */
export const EditorConfigKeeper = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const { groups } = useEditor(projectId);
  const branchId = useEditorBranch(projectId);
  const branchPath = useEditorBranchPath(projectId);
  const branchLayer = useBranchLayer(branchId);
  const layer = branchId ? branchLayer : MAIN;
  if (!layer) return null;
  const shown = new Set(groups.map(({ activeTabId }) => activeTabId));
  return (
    <>
      {[...shown].map(
        (fileId) =>
          fileId && (
            <FileRules
              key={fileId}
              projectId={projectId}
              fileId={fileId}
              layer={layer}
            />
          ),
      )}
      {branchId && branchPath && (
        <Rules
          key={branchPath}
          projectId={projectId}
          fileId={branchFileKey(branchId, branchPath)}
          path={branchPath}
          ids={[]}
          layer={layer}
        />
      )}
    </>
  );
};
