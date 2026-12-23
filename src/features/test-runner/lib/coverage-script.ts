import {
  COVERAGE_DIR,
  COVERAGE_PATH,
  COVERED_TESTS_PATH,
  REPORT_PATH,
} from "./runners";

/**
 * Runs in the container after Jest or Vitest. Their reports list every
 * statement of every file, tens of megabytes in a big project, so they are
 * boiled down to lines there and the page only reads the small result.
 */
export const COVERAGE_SCRIPT = String.raw`import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative } from "node:path";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

// Both runners put the whole coverage report in the test report as well.
// First, so the results show even when nothing was measured.
const tests = read("${REPORT_PATH}");
delete tests.coverageMap;
writeFileSync("${COVERED_TESTS_PATH}", JSON.stringify(tests));

const ranges = (lines) => {
  const parts = [];
  for (let i = 0; i < lines.length; i++) {
    const from = lines[i];
    while (lines[i + 1] === lines[i] + 1) i++;
    parts.push(from === lines[i] ? String(from) : from + "-" + lines[i]);
  }
  return parts.join(",");
};

const files = [];
const report = read("${COVERAGE_DIR}/coverage-final.json");
for (const [key, entry] of Object.entries(report)) {
  const file = entry.data || entry;
  const absolute = file.path || key;
  const path = (isAbsolute(absolute) ? relative(process.cwd(), absolute) : absolute)
    .replaceAll("\\", "/");
  if (path.startsWith("../") || path.includes("node_modules/")) continue;

  // A line ran if any statement starting on it did. If only some did, or a
  // branch on it was never taken, it is partly covered.
  const hits = new Map();
  const partial = new Set();
  for (const [id, place] of Object.entries(file.statementMap)) {
    const line = place.start.line;
    const count = file.s[id];
    if (hits.has(line) && count > 0 !== hits.get(line) > 0) partial.add(line);
    hits.set(line, Math.max(hits.get(line) || 0, count));
  }
  const branches = [0, 0];
  for (const [id, branch] of Object.entries(file.branchMap)) {
    const counts = file.b[id];
    const taken = counts.filter((count) => count > 0).length;
    branches[0] += taken;
    branches[1] += counts.length;
    const place = branch.loc || branch.locations[0];
    if (taken < counts.length && place && place.start) partial.add(place.start.line);
  }
  const functions = Object.values(file.f);
  const lines = [...hits.keys()].sort((a, b) => a - b);
  const ran = lines.filter((line) => hits.get(line) > 0);
  files.push({
    path,
    lines: [ran.length, lines.length],
    branches,
    functions: [functions.filter((count) => count > 0).length, functions.length],
    covered: ranges(ran.filter((line) => !partial.has(line))),
    partial: ranges(ran.filter((line) => partial.has(line))),
    missed: ranges(lines.filter((line) => !hits.get(line))),
  });
}
writeFileSync("${COVERAGE_PATH}", JSON.stringify({ files }));
`;
