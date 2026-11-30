import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergedEvent } from "../src/calendar/store.js";
import { type KeyEventView, keySvg, type KeyView, leftLabel, titleLines } from "../src/render/key.js";

const NOW = Date.parse("2026-03-02T10:00:00");
const midnight = (ms: number): number => {
	const d = new Date(ms);
	d.setHours(0, 0, 0, 0);
	return Math.round(d.getTime() / 1000);
};

function view(startInMin: number, over: Partial<KeyEventView> = {}, ev: Partial<MergedEvent> = {}): KeyEventView {
	const start = Math.round(NOW / 1000) + startInMin * 60;
	return {
		kind: "event",
		now: NOW,
		todayStart: midnight(NOW),
		tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
		stale: false,
		hasLink: true,
		event: {
			id: "e",
			title: "Sprint Review",
			start,
			end: start + 1800,
			dayStart: midnight(start * 1000),
			availability: 0,
			status: 1,
			calId: "c",
			calName: "Work",
			location: "",
			urls: [],
			mergedCount: 1,
			...ev,
		},
		...over,
	};
}

/** Every text on the key, in order. */
const texts = (svg: string): string[] => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1]!.trim()).filter(Boolean);

test("later today: the countdown in hours and minutes, the start time, the title", () => {
	const t = texts(keySvg(view(135)));
	assert.ok(t.includes("2h 15m"), t.join("|"));
	assert.ok(t.includes("Sprint Review") || (t.includes("Sprint") && t.includes("Review")), t.join("|"));
});

test("within the hour the figure is the minutes, with the unit beside it", () => {
	const svg = keySvg(view(25));
	assert.match(svg, />25<tspan[^>]*>min</);
	assert.match(svg, /#ffaa00/, "amber: soon");
});

test("in the final two minutes the whole key turns red and offers JOIN", () => {
	const svg = keySvg(view(2));
	assert.match(svg, /<rect width="144" height="144" fill="#ff0040"\/>/);
	assert.ok(texts(svg).includes("JOIN"));
	assert.ok(texts(svg).includes("2:00"));
});

test("JOIN only appears when there is a link to join", () => {
	assert.ok(!texts(keySvg(view(2, { hasLink: false }))).includes("JOIN"));
	assert.ok(!texts(keySvg(view(-10, { hasLink: false }))).includes("JOIN"));
});

test("a running meeting says NOW and how long is left", () => {
	const t = texts(keySvg(view(-18)));
	assert.ok(t.includes("NOW"), t.join("|"));
	assert.ok(t.includes("12m") && t.includes("left"), t.join("|"));
});

test("an event on another day shows the weekday and 'tomorrow'", () => {
	const t = texts(keySvg(view(24 * 60 + 30)));
	assert.ok(t.includes("tomorrow"), t.join("|"));
	assert.ok(t.some((s) => /^[A-Z][a-z]{2} \d\d:\d\d$/.test(s)), t.join("|"));
});

test("stale data is grey and labelled, so grey never reads as calm", () => {
	const t = texts(keySvg(view(25, { stale: true })));
	assert.ok(t.includes("STALE"));
});

test("a flash replaces nothing it shouldn't: the countdown stays, the word is added", () => {
	const t = texts(keySvg(view(25), { text: "JOINING", ok: true }));
	assert.ok(t.includes("JOINING") && t.includes("25"));
});

test("every message state has words on it", () => {
	const kinds: KeyView["kind"][] = [
		"booting",
		"needs-consent",
		"requesting",
		"denied",
		"no-calendars",
		"misconfigured",
		"error",
		"empty",
		"no-more",
	];
	for (const kind of kinds) {
		const t = texts(keySvg({ kind } as KeyView));
		assert.ok(t.length > 0, kind);
	}
	assert.deepEqual(texts(keySvg({ kind: "needs-consent" })), ["Hold to", "allow"]);
});

test("all text is at least 16 units, legible on a 72 px key", () => {
	const views: KeyView[] = [view(135), view(25), view(8), view(2), view(-18), view(24 * 60 + 30), view(25, { stale: true })];
	for (const v of views) {
		for (const m of keySvg(v, { text: "NO LINK", ok: false }).matchAll(/font-size="(\d+)"/g)) {
			assert.ok(Number(m[1]) >= 16, `font-size ${m[1]}`);
		}
	}
});

test("titles wrap at spaces into two lines and are cut after that", () => {
	assert.deepEqual(titleLines("Sprint Review"), ["Sprint", "Review"]);
	assert.deepEqual(titleLines("Next meeting"), ["Next meeting"]);
	assert.deepEqual(titleLines("Quarterly planning with the platform team"), ["Quarterly", "planning…"]);
	assert.deepEqual(titleLines("Supercalifragilistic"), ["Supercalifr…"]);
});

test("time left rounds up, so a meeting never shows 0m while it runs", () => {
	assert.equal(leftLabel(30_000), "1m");
	assert.equal(leftLabel(12 * 60_000), "12m");
	assert.equal(leftLabel(65 * 60_000), "1h 5m");
	assert.equal(leftLabel(120 * 60_000), "2h");
});

test("the ring fills by real length, not pathLength, so every renderer draws one arc", () => {
	const svg = keySvg(view(25));
	assert.doesNotMatch(svg, /pathLength/);
	const m = /stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(svg);
	assert.ok(m, "a dashed ring");
	assert.ok(Number(m[2]) >= Number(m[1]), "the gap is at least the whole ring: one dash, never a repeat");
});

test("an unanswered or maybe invitation is striped; an accepted one is not", () => {
	const striped = /stroke-opacity="0\.1\d"/;
	for (const rsvp of ["tentative", "pending"] as const) {
		assert.match(keySvg(view(30, {}, { rsvp })), striped, rsvp);
		assert.match(keySvg(view(-5, {}, { rsvp })), striped, `${rsvp}, running`);
		assert.match(keySvg(view(1, {}, { rsvp })), striped, `${rsvp}, imminent`);
	}
	assert.doesNotMatch(keySvg(view(30, {}, { rsvp: "accepted" })), striped);
	assert.doesNotMatch(keySvg(view(30)), striped);
});

test("the row's last key counts the running meetings it has no room for", () => {
	const t = texts(keySvg(view(-5, { more: 2 }, { title: "Quarterly planning review" })));
	assert.ok(t.includes("+2"), t.join(" | "));
	assert.ok(t.includes("Quarterly…"), "the title gets one line");
	assert.ok(!texts(keySvg(view(-5))).some((x) => x.startsWith("+")));
});

test("no colour is written as 8-digit hex, which Stream Deck's renderer misreads", () => {
	const views: KeyView[] = [view(1), view(-5), view(30, { stale: true }), view(1, {}, { rsvp: "pending" })];
	for (const v of views) assert.doesNotMatch(keySvg(v), /#[0-9a-f]{8}\b/i);
});
