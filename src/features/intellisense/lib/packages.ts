/** Helpers for finding which packages' types a project needs. */

const NODE_BUILTINS = new Set(
  "assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib".split(
    " ",
  ),
);

/** `@scope/pkg/sub` → `@scope/pkg`; null for paths, aliases and URLs. */
export const packageOf = (specifier: string): string | null => {
  if (specifier.startsWith("node:")) return "@types/node";
  if (/^[./#~]|^@\/|^[a-z]+:/i.test(specifier)) return null;
  const [first, second] = specifier.split("/");
  if (first.startsWith("@")) return second ? `${first}/${second}` : null;
  if (NODE_BUILTINS.has(first)) return "@types/node";
  return /^[\w.-]+$/.test(first) ? first : null;
};

/** The DefinitelyTyped package for one without its own types. */
export const typesPackageOf = (name: string) =>
  name.startsWith("@types/")
    ? null
    : `@types/${name.startsWith("@") ? name.slice(1).replace("/", "__") : name}`;

const IMPORTS =
  /(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*["']([^"'\n]+)["']/g;
const TYPE_REFERENCES = /\/\/\/\s*<reference\s+types=["']([^"']+)["']/g;

/** Packages a declaration file mentions, so their types can be loaded too. */
export const packagesIn = (text: string) => {
  const names = new Set<string>();
  for (const [, specifier] of text.matchAll(IMPORTS)) {
    const name = packageOf(specifier);
    if (name) names.add(name);
  }
  for (const [, name] of text.matchAll(TYPE_REFERENCES)) {
    const base = packageOf(name);
    if (base) names.add(base === "node" ? "@types/node" : base);
  }
  return names;
};
