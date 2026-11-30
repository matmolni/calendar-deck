/**
 * Runs ui/calendars.html (the calendar picker window) in headless Chrome
 * against scripts/ui/picker-harness.html, which plays the inspector with 37
 * calendars in four accounts, and checks search, folding, saving and the
 * "whole row" option. Writes e2e-out/picker.png to look at.
 *
 *   npm run e2e:ui
 *
 * Env: CHROME (path to a Chrome or Chromium binary).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const chrome = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find(
	(p) => p && existsSync(p),
);
if (!chrome) {
	console.log("SKIP  no Chrome found (set CHROME=/path/to/chrome)");
	process.exit(0);
}
const url = pathToFileURL(join(REPO, "scripts", "ui", "picker-harness.html")).href;
// The picker reaches its inspector through window.parent; file:// pages need this to share an origin.
const flags = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--virtual-time-budget=4000"];
const out = join(REPO, "e2e-out");
mkdirSync(out, { recursive: true });

const dom = execFileSync(chrome, [...flags, "--dump-dom", url], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
// The last match: the harness mentions the element in a comment too.
const raw = [...dom.matchAll(/<pre id="results">([^<]*)<\/pre>/g)].at(-1)?.[1] ?? "";
const decoded = raw.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
let results;
try {
	results = JSON.parse(decoded);
} catch {
	results = [{ name: "harness produced results", ok: false, detail: decoded.slice(0, 300) || "nothing" }];
}
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail && !r.ok ? `  — ${r.detail}` : ""}`);

execFileSync(chrome, [...flags, "--window-size=560,760", `--screenshot=${join(out, "picker.png")}`, url], { stdio: "ignore" });
console.log(`      screenshot: ${join(out, "picker.png")}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} picker checks passed`);
process.exitCode = failed ? 1 : 0;
