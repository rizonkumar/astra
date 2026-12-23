import type { StyleRequest, StyleResponse } from "./protocol";
import { StyleService } from "./style-service";

/** The CSS and Tailwind service off the main thread, so typing stays smooth. */
const scope = self as unknown as {
  postMessage: (message: StyleResponse) => void;
  onmessage: ((event: MessageEvent<StyleRequest>) => void) | null;
  location: Location;
};

let theme: Promise<string> | null = null;
const loadTheme = () => {
  theme ??= fetch(new URL("/tailwind-theme", scope.location.origin)).then(
    (response) => {
      if (!response.ok) throw new Error(`Tailwind theme: ${response.status}`);
      return response.text();
    },
  );
  theme.catch(() => {
    theme = null;
  });
  return theme;
};

const service = new StyleService(loadTheme);

scope.onmessage = async ({ data: { id, method, args } }) => {
  try {
    const run = service[method] as (...values: unknown[]) => unknown;
    scope.postMessage({ id, ok: true, result: await run(...args) });
  } catch (error) {
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
