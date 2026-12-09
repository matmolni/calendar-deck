import assert from "node:assert/strict";
import { test } from "node:test";
import {
	DEFAULT_CONFIG,
	initialSelection,
	isUnsure,
	needsSelection,
	readConfig,
	SAMPLE_CALENDAR,
	shapeEvents,
	titleKey,
	viewKind,
	type Config,
	type RawEvent,
} from "../src/calendar/store.js";

const NOW = Date.UTC(2026, 9, 16, 9, 0, 0);
const nowSec = Math.round(NOW / 1000);

function raw(startOffsetSec: number, over: Partial<RawEvent> = {}): RawEvent {
	const start = nowSec + startOffsetSec;
	return {
		id: `${startOffsetSec}-${over.calName ?? "Cal"}-${over.title ?? "Sprint Review"}`,
		title: "Sprint Review",
		start,
		end: start + 1800,
		dayStart: nowSec - (nowSec % 86_400),
		availability: 0,
		status: 1,
		calId: "c1",
		calName: "Cal",
		location: "",
		urls: [],
		...over,
	};
}

const cfg = (over: Partial<Config> = {}): Config => ({ ...DEFAULT_CONFIG, calendarIds: ["c1"], ...over });

test("events come back in chronological order", () => {
	const out = shapeEvents([raw(7_200, { title: "Later" }), raw(600, { title: "Sooner" })], cfg(), NOW);
	assert.deepEqual(
		out.map((e) => e.title),
		["Sooner", "Later"],
	);
});

test("the same event on many calendars collapses to one, counted", () => {
	const copies = ["Alice", "Bob", "Carol", "Dave"].map((calName) => raw(600, { calName }));
	copies.push(raw(600, { calName: "Dave2", title: "SprintReview" })); // same event, no space
	const out = shapeEvents(copies, cfg({ dedupe: true }), NOW);
	assert.equal(out.length, 1, "five copies become one entry");
	assert.equal(out[0]!.mergedCount, 5);
});

test("a different event at the same time is not collapsed into it", () => {
	const out = shapeEvents([raw(600), raw(600, { title: "Ops Daily", calName: "Team" })], cfg(), NOW);
	assert.equal(out.length, 2);
});

test("dedupe off keeps every copy", () => {
	const copies = ["A", "B", "C"].map((calName) => raw(600, { calName }));
	assert.equal(shapeEvents(copies, cfg({ dedupe: false }), NOW).length, 3);
});

test("events marked Free are dropped only while that filter is on", () => {
	const events = [raw(600), raw(1_200, { availability: 1, title: "Office Day" })];
	assert.equal(shapeEvents(events, cfg({ hideFree: true }), NOW).length, 1);
	assert.equal(shapeEvents(events, cfg({ hideFree: false }), NOW).length, 2);
});

test("showRunning decides whether an event in progress stays in the list", () => {
	const events = [raw(-600, { title: "Ops Daily" }), raw(1_800, { title: "Sprint Review" })];

	const shown = shapeEvents(events, cfg({ showRunning: true }), NOW);
	assert.equal(shown.length, 2);
	assert.equal(shown[0]!.title, "Ops Daily", "a running event sorts first, so the dial leads with it");

	const hidden = shapeEvents(events, cfg({ showRunning: false }), NOW);
	assert.equal(hidden.length, 1);
	assert.equal(hidden[0]!.title, "Sprint Review", "otherwise the dial counts down to what has not started");
});

test("hiding running events drops one exactly at its start, not before", () => {
	const justBefore = shapeEvents([raw(1)], cfg({ showRunning: false }), NOW);
	assert.equal(justBefore.length, 1, "a second before the start it is still upcoming");
	const atStart = shapeEvents([raw(0)], cfg({ showRunning: false }), NOW);
	assert.equal(atStart.length, 0, "at the start it is running and drops out");
});

test("an already finished event is never resurrected by the running filter", () => {
	// The probe window begins at now, so a finished event should not be present
	// at all; if one slips through, hiding running events must still drop it.
	const done = raw(-7_200);
	assert.equal(shapeEvents([done], cfg({ showRunning: false }), NOW).length, 0);
});

test("a finished event left over from the last read drops out, whatever the settings", () => {
	assert.equal(shapeEvents([raw(-7_200), raw(600)], cfg({ showRunning: true }), NOW).length, 1);
});

test("invitations you declined never show; maybe and unanswered ones do, marked unsure", () => {
	const out = shapeEvents(
		[
			raw(600, { title: "Declined", rsvp: "declined" }),
			raw(700, { title: "Maybe", rsvp: "tentative" }),
			raw(800, { title: "Unanswered", rsvp: "pending" }),
			raw(900, { title: "Accepted", rsvp: "accepted" }),
			raw(1_000, { title: "Own" }),
		],
		cfg(),
		NOW,
	);
	assert.deepEqual(
		out.map((e) => [e.title, isUnsure(e)]),
		[
			["Maybe", true],
			["Unanswered", true],
			["Accepted", false],
			["Own", false],
		],
	);
});

test("the same event on two calendars, accepted on one, is not marked unsure", () => {
	const [merged] = shapeEvents(
		[raw(600, { calName: "Shared", rsvp: "pending" }), raw(600, { calName: "Mine", rsvp: "accepted" })],
		cfg(),
		NOW,
	);
	assert.equal(merged?.mergedCount, 2);
	assert.equal(isUnsure(merged!), false);
});

test("each dial sees only its own calendars, not the shared union", () => {
	// One probe serves every dial by querying the union of their selections, so
	// the per-dial narrowing has to happen here. Without it a second dial
	// silently showed the first dial's events.
	const union = [
		raw(600, { calId: "work", title: "Sprint Review" }),
		raw(1_200, { calId: "private", title: "Dentist" }),
		raw(1_800, { calId: "colleague", title: "Ops Daily" }),
	];

	const work = shapeEvents(union, cfg({ calendarIds: ["work"] }), NOW);
	assert.deepEqual(
		work.map((e) => e.title),
		["Sprint Review"],
	);

	const personal = shapeEvents(union, cfg({ calendarIds: ["private"] }), NOW);
	assert.deepEqual(
		personal.map((e) => e.title),
		["Dentist"],
	);

	const both = shapeEvents(union, cfg({ calendarIds: ["work", "colleague"] }), NOW);
	assert.equal(both.length, 2);

	const none = shapeEvents(union, cfg({ calendarIds: [] }), NOW);
	assert.equal(none.length, 0, "nothing ticked shows nothing");
});

test("a key with nothing ticked says so; one saved before 1.0 with nothing ticked gets every calendar", () => {
	const calendars = [
		{ id: "work", name: "Work", source: "iCloud", writable: true },
		{ id: "birthdays", name: "Birthdays", source: "Other", writable: false },
		{ id: "anna", name: "Anna (Anna)", source: "Exchange", writable: true },
	];
	assert.equal(viewKind("ready", { configured: true, calendarIds: [] }), "no-calendars");
	assert.equal(viewKind("needs-consent", { configured: true, calendarIds: [] }), "needs-consent", "access comes first");
	assert.equal(viewKind("ready", { configured: true, calendarIds: ["work"] }), "ready");

	const fresh = readConfig(undefined);
	assert.ok(needsSelection(fresh));
	assert.deepEqual(initialSelection(fresh, calendars), ["work"], "own calendars, not colleagues'");
	assert.deepEqual(initialSelection(fresh, calendars, { readOnly: true }), ["work", "birthdays"], "All-Day keys get Birthdays");
	assert.equal(initialSelection(fresh, []), undefined, "nothing to pick from without access");

	const old = readConfig({ configured: true, calendarIds: [] });
	assert.equal(old.selectionVersion, 1);
	assert.ok(needsSelection(old));
	assert.deepEqual(initialSelection(old, calendars), ["work", "birthdays", "anna"]);

	const cleared = readConfig({ configured: true, calendarIds: [], selectionVersion: 2 });
	assert.ok(!needsSelection(cleared), "cleared on purpose stays cleared");
	assert.ok(!needsSelection(readConfig({ configured: true, calendarIds: ["work"] })));
});

test("duplicates only collapse within the calendars a dial actually selected", () => {
	const union = [
		raw(600, { calId: "work", calName: "Work" }),
		raw(600, { calId: "colleague", calName: "Colleague" }),
	];
	assert.equal(shapeEvents(union, cfg({ calendarIds: ["work"] }), NOW)[0]!.mergedCount, 1);
	assert.equal(shapeEvents(union, cfg({ calendarIds: ["work", "colleague"] }), NOW)[0]!.mergedCount, 2);
});

test("the harness's sample events show whatever calendars a key has chosen", () => {
	const out = shapeEvents([raw(600, { calId: SAMPLE_CALENDAR }), raw(700, { calId: "other" })], cfg({ calendarIds: ["mine"] }), NOW);
	assert.deepEqual(out.map((e) => e.calId), [SAMPLE_CALENDAR]);
});

test("titles in any script stay apart when merging duplicates", () => {
	const out = shapeEvents(
		[
			raw(600, { title: "Планёрка", calName: "A" }),
			raw(600, { title: "Ретро", calName: "B" }),
			raw(600, { title: "定例会議", calName: "C" }),
			raw(600, { title: "1on1", calName: "D" }),
		],
		cfg(),
		NOW,
	);
	assert.equal(out.length, 4);
	assert.ok(out.every((e) => e.mergedCount === 1));
	assert.equal(titleKey("Sprint Review"), titleKey("SprintReview"));
	assert.equal(titleKey("ＡＢＣ"), titleKey("abc"), "full-width letters fold");
});
