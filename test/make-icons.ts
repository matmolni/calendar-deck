/**
 * Draws the key's default image (manifest States[].Image: the action list
 * preview, and what a key shows before the plugin connects) with the live
 * renderer, so it never drifts from what keys really show.
 *
 *   npm run icons
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { allDaySvg } from "../src/render/all-day.js";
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
		title: "Next event",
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
	new URL("../../com.matmolni.calendar-deck.sdPlugin/imgs/actions/next-event-key/key.svg", import.meta.url),
);
writeFileSync(out, svg + "\n");
console.log(`wrote ${out}`);

// The All-Day key: a day with two all-day events, the first shown.
const allDay = allDaySvg({
	kind: "day",
	label: "Today",
	today: true,
	date: 2,
	index: 0,
	count: 2,
	before: 0,
	after: 2,
	stale: false,
	event: { id: "icon", title: "All-day event", start: dayStart, end: dayStart + 86_400, availability: 1, calId: "icon", calName: "Calendar" },
});
const allDayOut = fileURLToPath(
	new URL("../../com.matmolni.calendar-deck.sdPlugin/imgs/actions/all-day-key/key.svg", import.meta.url),
);
writeFileSync(allDayOut, allDay + "\n");
console.log(`wrote ${allDayOut}`);
