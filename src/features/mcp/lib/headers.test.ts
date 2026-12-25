import { expect, it } from "vitest";

import { collectHeaders, headersToSend } from "./headers";

it("sends the token and named headers, trimmed", () => {
  expect(
    collectHeaders(" t0ken ", [
      { name: " X-Team ", value: " a " },
      { name: "", value: " " },
    ]),
  ).toEqual([
    { name: "Authorization", value: "Bearer t0ken" },
    { name: "X-Team", value: "a" },
  ]);
});

it("keeps the saved headers when nothing was typed to replace them", () => {
  const headers = [{ name: "X-Team", value: "a" }];
  const send = (clear: boolean, replace: boolean, list = headers) =>
    headersToSend({ clear, replace, headers: list });
  expect(send(false, true, [])).toBeUndefined();
  expect(send(false, true)).toEqual(headers);
  expect(send(false, false)).toBeUndefined();
  expect(send(true, false)).toBeNull();
});
