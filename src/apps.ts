import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

/**
 * The apps a key's tap can open, for the inspector's app list. Read from the
 * folders macOS installs apps into; nothing is opened or run.
 */
export type AppInfo = { name: string; path: string };

/** Where apps live, most preferred first: a name found twice keeps the first. */
export const APP_DIRS = ["/Applications", "/System/Applications", join(homedir(), "Applications")];

/** Calendar apps, by bundle name: listed first, before every other app. */
export const CALENDAR_APPS = [
	"Calendar",
	"Fantastical",
	"BusyCal",
	"Microsoft Outlook",
	"Notion Calendar",
	"Morgen",
	"Amie",
	"Vimcal",
];

/**
 * Every .app in `dirs` and in their direct subfolders (Utilities, vendor
 * folders such as "Microsoft Office"), sorted by name. A folder that cannot be
 * read is skipped.
 */
export async function scanApps(dirs: readonly string[] = APP_DIRS): Promise<AppInfo[]> {
	const byName = new Map<string, AppInfo>();
	const visit = async (dir: string, depth: number): Promise<void> => {
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
		for (const entry of entries) {
			const path = join(dir, entry.name);
			if (entry.name.endsWith(".app")) {
				const name = basename(entry.name, ".app");
				if (!byName.has(name)) byName.set(name, { name, path });
			} else if (depth === 0 && entry.isDirectory() && !entry.name.startsWith(".")) {
				await visit(path, 1);
			}
		}
	};
	for (const dir of dirs) await visit(dir, 0);
	return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
