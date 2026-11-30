/**
 * Run by `npm version` (the "version" script) after it bumps package.json:
 * writes the same version into the plugin manifest, which Stream Deck wants
 * as four numbers (0.2.0 → 0.2.0.0), so the release commit carries both.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const file = join(ROOT, "com.matmolni.calendar-deck.sdPlugin", "manifest.json");
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const text = readFileSync(file, "utf8");
const next = text.replace(/("Version":\s*")\d+(?:\.\d+){2,3}(")/, `$1${version}.0$2`);
if (next === text && !text.includes(`"Version": "${version}.0"`)) throw new Error("manifest Version not found");
writeFileSync(file, next.endsWith("\n") ? next : `${next}\n`);
console.log(`manifest Version → ${version}.0`);
