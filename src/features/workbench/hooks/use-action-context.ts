import { useConvex } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { useCreateRulesFile } from "@/features/conversations/hooks/use-project-rules";
import { useFileSaver } from "@/features/editor/hooks/use-file-saver";

import { formatDocument } from "@/features/editor/lib/format-document";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import { registerWorkbenchSave } from "@/features/editor/lib/save-bridge";
import { tidyByHand } from "@/features/editor/lib/tidy-on-save";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { askForTests } from "@/features/test-runner/lib/write-tests";

import type { Id } from "../../../../convex/_generated/dataModel";
import { saveNow, type ActionContext } from "../actions";

export const useActionContext = (
  projectId: Id<"projects">,
  isDesktop: boolean,
) => {
  const router = useRouter();
  const convex = useConvex();
  const { flushAll } = useFileSaver();
  const { role, canReviewPulls } = useProjectAccess(projectId);
  const createRulesFile = useCreateRulesFile(projectId);

  const context = useMemo<ActionContext>(
    () => ({
      projectId,
      isDesktop,
      role,
      canReviewPulls,
      navigate: router.push,
      saveAll: async () => {
        if (useEditorPreferences.getState().formatOnSave) {
          await formatDocument(convex, { quiet: true });
        }
        const view = getActiveEditorView();
        if (view) tidyByHand(view);
        await flushAll();
      },
      format: () => formatDocument(convex),
      writeTests: (fileId) => askForTests(convex, projectId, fileId),
      createRulesFile,
    }),
    [
      projectId,
      isDesktop,
      role,
      canReviewPulls,
      router,
      convex,
      flushAll,
      createRulesFile,
    ],
  );

  useEffect(
    () => registerWorkbenchSave(() => saveNow(context.saveAll)),
    [context],
  );

  return context;
};
