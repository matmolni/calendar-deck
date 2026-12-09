import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { scanApps } from "../src/apps.js";

test("apps: found in the folders and one level below, first folder wins, sorted", async () => {
	const root = mkdtempSync(join(tmpdir(), "apps-"));
	try {
		const mk = (...parts: string[]) => mkdirSync(join(root, ...parts), { recursive: true });
		mk("Applications", "Zoom.app", "Contents");
		mk("Applications", "Utilities", "Terminal.app");
		mk("Applications", "Microsoft Office", "Microsoft Outlook.app");
		mk("Applications", "Deep", "Deeper", "Hidden.app");
		mk("Applications", ".hidden", "Secret.app");
		writeFileSync(join(root, "Applications", "notes.txt"), "");
		mk("System", "Calendar.app");
		mk("System", "Zoom.app");

		const apps = await scanApps([join(root, "Applications"), join(root, "System"), join(root, "missing")]);
		assert.deepEqual(
			apps.map((a) => a.name),
			["Calendar", "Microsoft Outlook", "Terminal", "Zoom"],
		);
		assert.equal(apps.find((a) => a.name === "Zoom")?.path, join(root, "Applications", "Zoom.app"));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
