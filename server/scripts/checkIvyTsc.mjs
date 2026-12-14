/**
 * Targeted IVY typecheck: runs tsc against tsconfig.ivy.json and fails only on
 * errors under IVY-owned paths (ignores pre-existing noise from transitive deps).
 */
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tsc = path.join(root, "node_modules/typescript/bin/tsc");

const result = spawnSync(
  process.execPath,
  [tsc, "--noEmit", "-p", "tsconfig.ivy.json", "--pretty", "false"],
  { cwd: root, encoding: "utf8" },
);

const output = `${result.stdout || ""}${result.stderr || ""}`;
const ivyPattern =
  /(^|\n)(server[\\/]ivy[\\/]|client[\\/]src[\\/](?:pages|components)[\\/]ivy[\\/]|client[\\/]src[\\/]components[\\/]IvyChatbot\.tsx|server[\\/]communications[\\/]ai\.ts|shared[\\/]ivySchema\.ts)/i;

const ivyErrors = output
  .split(/\r?\n/)
  .filter((line) => line.includes("error TS") && ivyPattern.test(line));

if (ivyErrors.length) {
  console.error("IVY TypeScript errors:\n" + ivyErrors.join("\n"));
  process.exit(1);
}

console.log("check:ivy — no IVY-owned TypeScript errors");
process.exit(0);
