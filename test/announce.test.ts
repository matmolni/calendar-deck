import assert from "node:assert/strict";
import { test } from "node:test";
import { Announcer } from "../src/announce.js";

const STARTED = Date.parse("2026-03-02T08:00:00");
const DAY = 86_400;

test("a repeating event chimes on every day it starts, not only the first", () => {
	const announcer = new Announcer(STARTED);
	// EventKit gives every occurrence of a series the same eventIdentifier.
	const monday = { id: "standup-series", start: Math.round(Date.parse("2026-03-02T09:00:00") / 1000) };
	const tuesday = { ...monday, start: monday.start + DAY };
	assert.equal(announcer.shouldAnnounce(monday, monday.start * 1000 + 1_000), true);
	assert.equal(announcer.shouldAnnounce(monday, monday.start * 1000 + 2_000), false, "once per start");
	assert.equal(announcer.shouldAnnounce(tuesday, tuesday.start * 1000 + 1_000), true);
});
