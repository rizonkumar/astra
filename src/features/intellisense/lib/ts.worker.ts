import * as ts from "typescript";

import type { TsRequest, TsResponse } from "./protocol";
import { TsService } from "./ts-service";

/** The TypeScript service off the main thread, so checking never blocks typing. */
const scope = self as unknown as {
  postMessage: (message: TsResponse) => void;
  onmessage: ((event: MessageEvent<TsRequest>) => void) | null;
  location: Location;
};

const ready = fetch(new URL("/typescript-libs", scope.location.origin)).then(
  async (response) => {
    if (!response.ok) {
      throw new Error(`TypeScript libraries: ${response.status}`);
    }
    return new TsService(ts, (await response.json()) as Record<string, string>);
  },
);
// Every request reports the failure; this only keeps it from being unhandled.
ready.catch(() => undefined);

scope.onmessage = async ({ data: { id, method, args } }) => {
  try {
    const service = await ready;
    const run = service[method] as (...values: unknown[]) => unknown;
    scope.postMessage({ id, ok: true, result: run(...args) });
  } catch (error) {
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
