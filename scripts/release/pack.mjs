/**
 * Builds the plugin and packs it into dist/CalendarDeck.streamDeckPlugin, the
 * file users download from a GitHub release and open to install.
 *
 *   npm run pack
 *
 * package.json's version is the one source of truth: the manifest must carry
 * the same version (npm version keeps them together, see sync-version.mjs),
 * and in CI the pushed tag must be v<version>. `streamdeck pack` leaves out
 * logs/ and drops the manifest's Nodejs.Debug, so the dev folder packs as is.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLUGIN = "com.matmolni.calendar-deck.sdPlugin";
const OUT = join(ROOT, "dist");
const NAME = "CalendarDeck.streamDeckPlugin";

const fail = (message) => {
	console.error(`pack: ${message}`);
	process.exit(1);
};

const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const manifestFile = join(ROOT, PLUGIN, "manifest.json");
const manifestText = readFileSync(manifestFile, "utf8");
const manifest = JSON.parse(manifestText);
if (manifest.Version !== `${version}.0`) {
	fail(`manifest Version ${manifest.Version} does not match package.json ${version} (expected ${version}.0)`);
}
const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined;
if (tag && tag !== `v${version}`) fail(`tag ${tag} does not match package.json version ${version}`);

const run = (cmd, args, env = process.env) => execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit", env });
// A release build: no developer deep links, info-level logging (see src/build.d.ts).
run("npm", ["run", "build"], { ...process.env, CALENDAR_DECK_RELEASE: "1" });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
try {
	run("npx", ["streamdeck", "pack", PLUGIN, "--output", OUT, "--no-update-check"]);
} finally {
	// streamdeck pack rewrites the source manifest (dropping its final newline).
	writeFileSync(manifestFile, manifestText);
}
renameSync(join(OUT, `${manifest.UUID}.streamDeckPlugin`), join(OUT, NAME));
console.log(`pack: dist/${NAME} (v${version})`);
