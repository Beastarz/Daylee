// VS Code terminals on Windows can start in "c:\..." instead of "C:\...". Vitest then loads itself
// twice and finds no tests, so start it from the folder's real name.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

const cwd = realpathSync.native(import.meta.dirname);
const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run"], { cwd, stdio: "inherit" });
process.exit(run.status ?? 1);
