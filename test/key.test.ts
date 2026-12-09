import assert from "node:assert/strict";
import { test } from "node:test";
import type { MergedEvent } from "../src/calendar/store.js";
import { fitTitle, type KeyEventView, keySvg, type KeyView, RING_LENGTH } from "../src/render/key.js";
import { labelText, leftLabel, untilLabel, urgency } from "../src/render/timing.js";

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

/** The time line at the bottom of the key, as read: "in 25min". */
const timeLine = (svg: string): string =>
	[...svg.matchAll(/<text x="[\d.]+" y="127"[^>]*>(.*?)<\/text>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, "").trim()).join(" ");

test("later today: the time left in hours and minutes, the start time, the title", () => {
	const svg = keySvg(view(135));
	const t = texts(svg);
	assert.equal(timeLine(svg), "in 2:15h");
	assert.ok(t.includes("Sprint Review") || (t.includes("Sprint") && t.includes("Review")), t.join("|"));
});

test("within the hour: 'in' apart, the minutes with their unit against them, words grey", () => {
	const svg = keySvg(view(25));
	assert.equal(timeLine(svg), "in 25min");
	const parts = [...svg.matchAll(/<text x="([\d.]+)" y="127"[^>]*fill="([^"]+)"[^>]*>(.*?)<\/text>/g)];
	assert.deepEqual(
		parts.map((m) => [m[3], m[2]]),
		[
			["in", "#9aa1ab"],
			['25<tspan font-size="17" font-weight="600" fill="#9aa1ab">min</tspan>', "#ffcc00"],
		],
	);
	assert.ok(Number(parts[1]![1]) - Number(parts[0]![1]) > 15, "'in' and the figure are placed apart");
	assert.doesNotMatch(svg, /dx=|> | </, "no spaces or dx for the renderer to drop");
	assert.match(svg, /#ffcc00/, "yellow: within half an hour");
});

test("in the final two minutes the whole key turns red and offers JOIN", () => {
	const svg = keySvg(view(2));
	assert.match(svg, /<rect width="144" height="144" fill="#f23f43"\/>/);
	assert.ok(texts(svg).includes("JOIN"));
	assert.equal(timeLine(svg), "in 2min");
});

test("JOIN only appears when there is a link to join", () => {
	assert.ok(!texts(keySvg(view(2, { hasLink: false }))).includes("JOIN"));
	assert.ok(!texts(keySvg(view(-10, { hasLink: false }))).includes("JOIN"));
});

test("a running event says NOW and how long is left", () => {
	const t = texts(keySvg(view(-18)));
	assert.ok(t.includes("NOW"), t.join("|"));
	assert.equal(timeLine(keySvg(view(-18))), "12min left");
});

test("an event on another day shows the weekday and 'tomorrow'", () => {
	const t = texts(keySvg(view(24 * 60 + 30)));
	assert.ok(t.includes("tomorrow"), t.join("|"));
	assert.match(keySvg(view(24 * 60 + 30)), /<text x="72" y="127"[^>]*text-anchor="middle">tomorrow</, "centred exactly");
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
		"no-data",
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

test("the title is as large as it fits: one line for short ones, up to three as it shrinks", () => {
	const short = fitTitle("Lunch");
	assert.deepEqual(short.lines, ["Lunch"]);
	assert.equal(short.size, 28);
	const two = fitTitle("Sprint Review");
	assert.ok(two.lines.length <= 2 && two.size >= 24, JSON.stringify(two));
	const long = fitTitle("Weekly sync with the web team");
	assert.ok(long.lines.length === 3 && long.size >= 18, JSON.stringify(long));
	assert.equal(long.lines.join(" "), "Weekly sync with the web team", "nothing cut while it fits");
	assert.ok(fitTitle("Supercalifragilisticexpialidocious").lines.length > 1, "a long word breaks");
});

test("a title too long for three lines is cut with an ellipsis", () => {
	const t = fitTitle("Cross-team quarterly business review and roadmap planning offsite with leadership");
	assert.equal(t.lines.length, 3);
	assert.ok(t.lines[2]!.endsWith("…"), t.lines.join("|"));
});

test("the title is the key's largest text and sits above the time left", () => {
	const svg = keySvg(view(135, {}, { title: "Standup" }));
	const title = /<text x="72" y="(\d+)"[^>]*font-size="(\d+)"[^>]*>Standup</.exec(svg);
	const time = /<text x="[\d.]+" y="(\d+)"[^>]*font-size="(\d+)"[^>]*>2:15</.exec(svg);
	assert.ok(title && time, svg);
	assert.ok(Number(title[2]) > Number(time[2]), "title larger");
	assert.ok(Number(title[1]) < Number(time[1]), "title above");
});

test("time labels read 'in <figure><unit>' at every magnitude, and round up", () => {
	const until = (ms: number, day = 0) => labelText(untilLabel(ms, day));
	assert.equal(until(30_000), "in 30sec");
	assert.equal(until(4_200), "in 5sec");
	assert.equal(until(30_001), "in 1min", "seconds only in the last half minute");
	assert.equal(until(40 * 60_000), "in 40min");
	assert.equal(until(59 * 60_000 + 1), "in 1:00h");
	assert.equal(until(135 * 60_000), "in 2:15h");
	assert.equal(until(20 * 3_600_000, 1), "tomorrow");
	assert.equal(until(96 * 3_600_000, 4), "in 4 days", "a whole word keeps its space");
	const left = (ms: number) => labelText(leftLabel(ms));
	assert.equal(left(30_000), "1min left");
	assert.equal(left(12 * 60_000), "12min left");
	assert.equal(left(65 * 60_000), "1:05h left");
	assert.equal(left(120 * 60_000), "2:00h left");
});

test("the ring fills by real length, not pathLength, so every renderer draws one arc", () => {
	const svg = keySvg(view(25));
	assert.doesNotMatch(svg, /pathLength/);
	const m = /stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(svg);
	assert.ok(m, "a dashed ring");
	assert.ok(Number(m[2]) >= Number(m[1]), "the gap is at least the whole ring: one dash, never a repeat");
});

test("the ring's arc ends where a minute hand would point over the last hour", () => {
	const dash = (mins: number) => Number(/stroke-dasharray="([\d.]+)/.exec(keySvg(view(mins)))![1]) / RING_LENGTH;
	assert.ok(Math.abs(dash(45) - 0.25) < 0.005, "3 o'clock at 45 min");
	assert.ok(Math.abs(dash(30) - 0.5) < 0.005, "6 o'clock at 30 min");
	assert.ok(Math.abs(dash(5) - 11 / 12) < 0.01, "11 o'clock at 5 min, in the orange band too");
});

test("an unanswered or maybe invitation is striped; an accepted one is not", () => {
	const striped = /M-135 144L9 0/;
	for (const rsvp of ["tentative", "pending"] as const) {
		assert.match(keySvg(view(30, {}, { rsvp })), striped, rsvp);
		assert.match(keySvg(view(-5, {}, { rsvp })), striped, `${rsvp}, running`);
		assert.match(keySvg(view(1, {}, { rsvp })), striped, `${rsvp}, imminent`);
	}
	assert.doesNotMatch(keySvg(view(30, {}, { rsvp: "accepted" })), striped);
	assert.doesNotMatch(keySvg(view(30)), striped);
});

test("the row's last key counts the running events it has no room for, over the time left", () => {
	const svg = keySvg(view(-5, { more: 2 }, { title: "Quarterly planning review" }));
	const t = texts(svg);
	assert.ok(t.includes("+2"), t.join(" | "));
	assert.ok(t.includes("25") && t.includes("left"), "the time left stays");
	assert.ok(svg.indexOf(">+2<") > svg.indexOf(">left<"), "the pill is drawn over it");
	assert.ok(t.includes("Quarterly"), "the title stays whole");
	assert.ok(!texts(keySvg(view(-5))).some((x) => x.startsWith("+")));
});

test("no colour is written as 8-digit hex, which Stream Deck's renderer misreads", () => {
	const views: KeyView[] = [view(1), view(-5), view(30, { stale: true }), view(1, {}, { rsvp: "pending" })];
	for (const v of views) assert.doesNotMatch(keySvg(v), /#[0-9a-f]{8}\b/i);
});

test("band edges: grey past an hour, then blue, yellow, orange and red", () => {
	const at = (min: number) => urgency(min * 60_000, false);
	assert.deepEqual([61, 60, 31, 30, 11, 10, 3, 2, 0.1].map(at), [
		"later",
		"calm",
		"calm",
		"soon",
		"soon",
		"near",
		"near",
		"imminent",
		"imminent",
	]);
});

test("more than an hour out the key is grey: no progress on the ring, no band colour", () => {
	const svg = keySvg(view(135));
	assert.doesNotMatch(svg, /stroke-dasharray/, "no progress arc");
	assert.doesNotMatch(svg, /#0080ff|#ffcc00|#ff6600|#f23f43/);
	assert.match(keySvg(view(45)), /stroke="#0080ff"[^>]*stroke-dasharray/, "within the hour: blue");
});

test("in the last ten seconds a key flashes at 2 Hz, between the red key and a dark one", () => {
	const red = /<rect width="144" height="144" fill="#f23f43"\/>/;
	const at = (offsetMs: number, blink = true) => {
		const start = Math.round(NOW / 1000) + 5; // five seconds out
		return keySvg(view(0, { now: start * 1000 - 5_000 + offsetMs, blink }, { start, end: start + 1800 }));
	};
	assert.match(at(0), red, "lit");
	assert.doesNotMatch(at(250), red, "dark a quarter second later");
	assert.match(at(250), /stroke="#f23f43"/, "the dark phase keeps the red on its ring");
	assert.match(at(500), red, "lit again");
	assert.match(at(250, false), red, "with flashing off it stays red");
	assert.match(keySvg(view(1, { now: NOW + 250, blink: true })), red, "before the last ten seconds it does not flash");
});
