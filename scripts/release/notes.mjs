/**
 * Prints the release notes for a version: its section of CHANGELOG.md, the
 * hand-written, user-facing summary published on the GitHub release.
 *
 *   node scripts/release/notes.mjs [version]   (default: package.json's)
 *
 * Exits non-zero when the section is missing or empty, so neither
 * `npm version` nor the release workflow can go ahead without notes.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function notesFor(changelog, version) {
	const lines = changelog.split("\n");
	const start = lines.findIndex((l) => new RegExp(`^## v?${version.replaceAll(".", "\\.")}(\\s|$)`).test(l));
	if (start < 0) return null;
	const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
	const body = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
	return body || null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const version = process.argv[2] ?? JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
	const notes = notesFor(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"), version);
	if (!notes) {
		console.error(`notes: CHANGELOG.md has no "## ${version}" section with text; write the release notes first`);
		process.exit(1);
	}
	console.log(notes);
}
