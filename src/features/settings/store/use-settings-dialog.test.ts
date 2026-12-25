import { expect, it } from "vitest";

import { useSettingsDialog } from "./use-settings-dialog";

it("keeps rules typed while the ones before them were being saved", () => {
  const { setRulesDraft, rulesSaved } = useSettingsDialog.getState();
  setRulesDraft("Be brief.");
  setRulesDraft("Be brief. Use tabs.");
  rulesSaved("Be brief.");
  expect(useSettingsDialog.getState().rulesDraft).toBe("Be brief. Use tabs.");
  rulesSaved("Be brief. Use tabs.");
  expect(useSettingsDialog.getState().rulesDraft).toBeNull();
});
