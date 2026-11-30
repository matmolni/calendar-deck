/**
 * Draws the key's default image (manifest States[].Image: the action list
 * preview, and what a key shows before the plugin connects) with the live
 * renderer, so it never drifts from what keys really show.
 *
 *   npm run icons
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keySvg } from "../src/render/key.js";

const now = Date.parse("2026-03-02T10:05:00");
const start = Math.round(now / 1000) + 25 * 60;
const midnight = new Date(now);
midnight.setHours(0, 0, 0, 0);
const dayStart = Math.round(midnight.getTime() / 1000);

const svg = keySvg({
	kind: "event",
	now,
	todayStart: dayStart,
	tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
	stale: false,
	hasLink: true,
	event: {
		id: "icon",
		title: "Next meeting",
		start,
		end: start + 1800,
		dayStart,
		availability: 0,
		status: 1,
		calId: "icon",
		calName: "Calendar",
		location: "",
		urls: [],
		mergedCount: 1,
	},
});
const out = fileURLToPath(
	new URL("../../com.matmolni.next-meeting.sdPlugin/imgs/actions/next-meeting-key/key.svg", import.meta.url),
);
writeFileSync(out, svg + "\n");
console.log(`wrote ${out}`);
