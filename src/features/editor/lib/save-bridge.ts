let save: (() => void) | null = null;

/** Lets the editor itself (Vim's ":w") run the workbench's Save all. */
export const registerWorkbenchSave = (run: () => void) => {
  save = run;
  return () => {
    if (save === run) save = null;
  };
};

export const runWorkbenchSave = () => save?.();
