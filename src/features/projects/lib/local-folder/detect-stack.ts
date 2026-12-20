import type { TemplateId } from "@/features/templates/catalog";

import type { FolderFile } from "./scan";

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/**
 * The starter template whose icon fits an imported folder: package.json
 * dependencies first (Next → Vite/React → Express), then a root index.html.
 */
export const detectStack = async (
  files: FolderFile[],
): Promise<TemplateId | undefined> => {
  const pkgFile = files.find((entry) => entry.path === "package.json");
  if (pkgFile) {
    try {
      const pkg = JSON.parse(await pkgFile.file.text()) as PackageJson;
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if ("next" in deps) return "nextjs";
      if ("react" in deps || "vite" in deps) return "vite-react";
      if ("express" in deps) return "express";
    } catch {
      // Not valid JSON: fall through to the file checks.
    }
  }
  if (files.some((entry) => entry.path === "index.html")) return "static";
  return undefined;
};
