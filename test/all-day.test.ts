import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { JsonObject } from "@elgato/utils";
import { dayLabel, dayStartMs, eventsOnDay, shapeAllDay, spanAround } from "../src/calendar/days.js";
import type { AllDayEvent, AuthStatus, CalendarState } from "../src/calendar/store.js";
import { AllDayController, type AllDayStoreLike } from "../src/keys/all-day.js";
import { type KeyHandle, LONG_PRESS_MS } from "../src/keys/controller.js";
import { allDaySvg } from "../src/render/all-day.js";
import { svgOf } from "../src/lib/svg.js";
import type { System } from "../src/system.js";

/** Monday 2 March 2026, 10:00 local time. */
const NOW = Date.parse("2026-03-02T10:00:00");
const day = (offset: number): number => Math.round(dayStartMs(NOW, offset) / 1000);

/** An all-day event from `first` to `last` days from today, ending as EventKit's do: 23:59:59 of its last day. */
function allDay(id: string, first: number, last: number, title: string, over: Partial<AllDayEvent> = {}): AllDayEvent {
	return { id, title, start: day(first), end: day(last + 1) - 1, availability: 1, calId: "home", calName: "Home", ...over };
}

/**
 * Which of the day's events the ring's sides mark, as "2/3"; "" when they mark
 * none. Checks both sides agree.
 */
function page(svg: string): string {
	const side = (x: number): string[] =>
		[...svg.matchAll(new RegExp(`<circle cx="${x}" cy="[\\d.]+" r="[\\d.]+" fill="([^"]+)"`, "g"))].map((m) => m[1]!);
	const [left, right] = [side(5), side(139)];
	assert.deepEqual(left, right, "both sides mark the same event");
	return left.length ? `${left.indexOf("#c9ced6") + 1}/${left.length}` : "";
}

/** The day bar as "x" for the day shown and "-" for the others: "--x-"; "" without one. */
const dayBar = (svg: string): string =>
	[...svg.matchAll(/<path d="M[\d.]+ 117[^"]*" fill="([^"]+)"/g)].map((m) => (m[1] === "#f2f4f7" ? "x" : "-")).join("");

const titled = (title: string): RegExp => new RegExp(`>${title.split(" ").join("(?: |</text><text[^>]*>)")}<`);

test("days are named Today, Tomorrow, then by weekday, with the date from a week out", () => {
	const names = [0, 1, 2, 6, 7, 9].map((n) => dayLabel(dayStartMs(NOW, n), n));
	assert.deepEqual(names, ["Today", "Tomorrow", "Wednesday", "Sunday", "Mon 9", "Wed 11"]);
});

test("an event spanning several days is on each of them, and not the day after", () => {
	const market = allDay("m", -1, 1, "Market");
	assert.deepEqual([-1, 0, 1, 2].map((n) => eventsOnDay([market], dayStartMs(NOW, n)).length), [1, 1, 1, 0]);
	// Some calendars end an all-day event on the next midnight instead.
	const midnightEnd = { ...allDay("b", 0, 0, "Birthday"), end: day(1) };
	assert.deepEqual([0, 1].map((n) => eventsOnDay([midnightEnd], dayStartMs(NOW, n)).length), [1, 0]);
});

test("a day's events start with the ones that began earlier, then by title", () => {
	const events = [allDay("z", 0, 0, "Zoo day"), allDay("b", 0, 0, "Birthday"), allDay("m", -2, 0, "Market")];
	assert.deepEqual(
		eventsOnDay(events, dayStartMs(NOW, 0)).map((e) => e.title),
		["Market", "Birthday", "Zoo day"],
	);
});

test("an event knows how many days it runs before and after the day shown", () => {
	assert.deepEqual(spanAround(allDay("m", -2, 3, "Market"), dayStartMs(NOW, 0)), { before: 2, after: 3 });
	assert.deepEqual(spanAround(allDay("m", -2, 3, "Market"), dayStartMs(NOW, 3)), { before: 5, after: 0 });
	assert.deepEqual(spanAround(allDay("b", 0, 0, "Birthday"), dayStartMs(NOW, 0)), { before: 0, after: 0 });
	assert.deepEqual(spanAround({ ...allDay("b", 0, 0, "Birthday"), end: day(1) }, dayStartMs(NOW, 0)), { before: 0, after: 0 }, "a midnight end");
});

test("shaping keeps Free events, drops declined ones, other calendars and duplicates", () => {
	const raw = [
		allDay("a", 0, 0, "Holiday"),
		allDay("b", 0, 0, "holiday", { calId: "work", rsvp: "tentative" }),
		allDay("c", 0, 0, "Offsite", { rsvp: "declined" }),
		allDay("d", 0, 0, "Colleague's leave", { calId: "shared" }),
	];
	const shaped = shapeAllDay(raw, { calendarIds: ["home", "work"], dedupe: true });
	assert.deepEqual(shaped.map((e) => e.title), ["Holiday"]);
	assert.equal(shaped[0]!.rsvp, undefined, "the answered copy wins");
	assert.equal(shapeAllDay(raw, { calendarIds: ["home", "work"], dedupe: false }).length, 2);
});

test("two all-day events in another script on one day are not merged", () => {
	const raw = [allDay("a", 0, 0, "Новый год"), allDay("b", 0, 0, "День рождения Анны", { calId: "work" })];
	assert.equal(shapeAllDay(raw, { calendarIds: ["home", "work"], dedupe: true }).length, 2);
});

test("the faces keep to what Stream Deck's renderer draws", () => {
	const event = allDay("a", 0, 0, "Holiday", { rsvp: "pending" });
	for (const svg of [
		allDaySvg({ kind: "day", label: "Today", today: true, date: 2, index: 1, count: 3, before: 5, after: 1, stale: false, event }),
		allDaySvg({ kind: "day", label: "Friday", today: false, date: 6, index: 0, count: 0, before: 0, after: 0, stale: false }),
		allDaySvg({ kind: "day", label: "Tomorrow", today: false, date: 3, index: 0, count: 1, before: 0, after: 0, stale: true, event }),
	]) {
		assert.doesNotMatch(svg, /<pattern|<clipPath|pathLength|#[0-9a-f]{8}\b/i);
	}
});

class FakeStore implements AllDayStoreLike {
	state: CalendarState = {
		kind: "ready",
		events: [],
		allDay: [
			allDay("market", -1, 1, "Christmas Market"),
			allDay("bday", 0, 0, "Mum's birthday"),
			allDay("freeze", 0, 0, "Release freeze", { rsvp: "pending" }),
			allDay("offsite", 3, 4, "Team Offsite"),
		],
		todayStart: day(0),
		tz: "Europe/Budapest",
		stale: false,
		widened: false,
		lastProbeAt: NOW,
	};
	listeners = new Set<() => void>();
	reach = new Map<string, number>();
	accessRequests = 0;
	getState = () => this.state;
	now = () => Date.now();
	onChange = (cb: () => void) => {
		this.listeners.add(cb);
		return { dispose: () => this.listeners.delete(cb) };
	};
	setSelection = () => {};
	dropSelection = () => {};
	setVisible = () => {};
	setAllDayReach = (viewer: string, days: number) => {
		this.reach.set(viewer, days);
	};
	refresh = async () => {};
	requestAccess = async (): Promise<AuthStatus> => {
		this.accessRequests++;
		return 0;
	};
	listCalendars = async () => [];
	set(patch: Partial<CalendarState>): void {
		this.state = { ...this.state, ...patch };
		for (const cb of this.listeners) cb();
	}
}

type FakeKey = KeyHandle & { images: string[]; last(): string };
const key = (column: number, row = 0, deviceId = "deck"): FakeKey => {
	const images: string[] = [];
	return {
		coordinates: { column, row },
		deviceId,
		images,
		last: () => svgOf(images.at(-1) ?? ""),
		setImage: async (image: string) => {
			images.push(image);
		},
		setSettings: async (_s: JsonObject) => {},
	};
};

let store: FakeStore;
let calendarOn: (string | undefined)[];
let privacy: string[];
let keys: AllDayController;
const configured = { configured: true, calendarIds: ["home"] };

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
	store = new FakeStore();
	calendarOn = [];
	privacy = [];
	const system: System = {
		open: (t) => privacy.push(t),
		openApp: async () => false,
		openCalendar: (eventId) => calendarOn.push(eventId),
		launchApp: async () => false,
		play: () => {},
	};
	keys = new AllDayController({ store, system, openUrl: async () => {}, log: { error: () => {}, info: () => {} }, tick: false });
});

afterEach(() => mock.timers.reset());

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Places a row of `n` keys left to right; returns them in order. */
function row(n: number): FakeKey[] {
	const ks = Array.from({ length: n }, (_, i) => key(i));
	// Placed out of order: position decides, not placement.
	[...ks.keys()].reverse().forEach((i) => keys.add(`k${i}`, ks[i]!, configured));
	return ks;
}

test("a row of keys counts off days: today, tomorrow, then weekdays", () => {
	const [today, tomorrow, wed, thu] = row(4);
	assert.match(today!.last(), />Today</);
	assert.match(tomorrow!.last(), />Tomorrow</);
	assert.match(wed!.last(), />Wednesday</);
	assert.match(thu!.last(), />Thursday</);
	assert.equal(store.reach.get("all-day"), 4, "the probe reads as many days as the row has keys");
});

test("a day with several events shows one, its sides marking which of how many", () => {
	const [today] = row(1);
	assert.match(today!.last(), titled("Christmas Market"));
	assert.equal(page(today!.last()), "1/3");
});

test("an event over several days has a bar of its days, this one lit", () => {
	store.set({ allDay: [allDay("trip", -2, 1, "Trip")] });
	const [today, tomorrow, wed] = row(3);
	assert.equal(dayBar(today!.last()), "--x-");
	assert.equal(dayBar(tomorrow!.last()), "---x");
	assert.equal(dayBar(wed!.last()), "", "past its end");
	assert.equal(page(today!.last()), "", "one event: plain sides");
});

test("the day bar is rounded right over only where the event starts and ends", () => {
	const blocks = (first: number, last: number): string[] => {
		store.set({ allDay: [allDay("e", first, last, "Event")] });
		const [k] = row(1);
		keys.remove("k0");
		return [...k!.last().matchAll(/<path d="(M[\d.]+ 117[^"]*)"/g)].map((m) => m[1]!);
	};
	// The corner radii, left and right: every block rounded, the event's ends fully (5, half the bar).
	const radii = (d: string): [number, number] => {
		const arcs = [...d.matchAll(/a([\d.]+) /g)].map((m) => Number(m[1]));
		return [arcs[2]!, arcs[0]!];
	};
	const three = blocks(-1, 1);
	assert.deepEqual(three.map(radii), [[5, 3], [3, 3], [3, 5]]);
	// Ten days on: three shown after today, and the last of them only softly rounded, as it goes on.
	const long = blocks(0, 10);
	assert.equal(long.length, 4);
	assert.deepEqual(radii(long[0]!), [5, 3]);
	assert.deepEqual(radii(long[3]!), [3, 3]);
});

test("the side dots sit on the ring's sides, centred on the key's middle", () => {
	const svg = allDaySvg({ kind: "day", label: "Today", today: true, date: 9, event: allDay("a", 0, 0, "A"), index: 1, count: 3, before: 0, after: 0, stale: false });
	const ys = [...svg.matchAll(/<circle cx="5" cy="([\d.]+)" r="3"/g)].map((m) => Number(m[1]));
	assert.deepEqual(ys, [60, 72, 84]);
});

test("tapping cycles through the day's events and round again", () => {
	const [today] = row(1);
	const seen: string[] = [];
	for (let i = 0; i < 4; i++) {
		seen.push(page(today!.last()));
		keys.keyDown("k0");
		keys.keyUp("k0");
	}
	assert.deepEqual(seen, ["1/3", "2/3", "3/3", "1/3"]);
	assert.deepEqual(calendarOn, [], "cycling opens nothing");
});

test("an unanswered invitation is striped", () => {
	const [today] = row(1);
	keys.tap("k0");
	keys.tap("k0");
	assert.match(today!.last(), titled("Release freeze"));
	assert.match(today!.last(), /M-135 144L9 0/);
});

test("a one-day event shows its calendar, and a tap on a day with one event does nothing", () => {
	store.set({ allDay: [allDay("bday", 1, 1, "Mum's birthday")] });
	const [, tomorrow] = row(2);
	assert.match(tomorrow!.last(), titled("Mum's birthday"));
	assert.match(tomorrow!.last(), />Home</);
	assert.equal(page(tomorrow!.last()), "", "no marks for a single event");
	const before = tomorrow!.images.length;
	keys.keyDown("k1");
	keys.keyUp("k1");
	assert.deepEqual(calendarOn, []);
	assert.equal(tomorrow!.images.length, before, "the key does not change");
});

test("a hold opens the calendar on the event shown, even on a day with several", async () => {
	row(1);
	keys.tap("k0");
	keys.keyDown("k0");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	keys.keyUp("k0");
	assert.deepEqual(calendarOn, ["bday"]);
});

test("a day with nothing on it shows a quiet calendar leaf with its date", () => {
	const ks = row(3);
	const svg = ks[2]!.last();
	assert.match(svg, />Wednesday</);
	assert.match(svg, />4</, "the date");
	assert.doesNotMatch(svg, />Christmas Market</);
	keys.tap("k2");
	assert.deepEqual(calendarOn, [], "a tap does nothing");
});

test("at midnight every key moves on a day and starts at the first event", () => {
	const [today, tomorrow] = row(2);
	keys.tap("k0");
	assert.equal(page(today!.last()), "2/3");
	mock.timers.setTime(dayStartMs(NOW, 1) + 1000);
	keys.render();
	assert.match(today!.last(), />Today</);
	assert.match(today!.last(), titled("Christmas Market"));
	assert.equal(page(today!.last()), "", "one event left today");
	assert.equal(dayBar(today!.last()), "--x", "its last day");
	assert.match(tomorrow!.last(), />Tomorrow</);
	assert.match(tomorrow!.last(), />4</, "Wednesday the 4th, empty");
});

test("without calendar access the first key asks to be held, and the hold asks", async () => {
	store.set({ kind: "needs-consent", allDay: [] });
	const [today, tomorrow] = row(2);
	assert.match(today!.last(), />Hold to</);
	assert.match(tomorrow!.last(), />Tomorrow</);
	assert.match(tomorrow!.last(), />—</);
	keys.keyDown("k0");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	assert.equal(store.accessRequests, 1);
});

test("keys with other calendars, or on another device, count their own days", () => {
	row(2);
	const other = key(2);
	keys.add("other", other, { configured: true, calendarIds: ["work"] });
	const plus = key(0, 0, "plus");
	keys.add("plus", plus, configured);
	assert.match(other.last(), />Today</);
	assert.match(plus.last(), />Today</);
	assert.match(plus.last(), titled("Christmas Market"));
});

test("a tap setting changed on one key reaches its row", () => {
	const saved: JsonObject[] = [];
	const a = key(0);
	const b = { ...key(1), setSettings: async (s: JsonObject) => void saved.push(s) };
	keys.add("a", a, configured);
	keys.add("b", b, configured);
	keys.updateSettings("a", { ...configured, tapAction: "none" });
	assert.equal(saved.at(-1)?.tapAction, "none");
	keys.keyDown("b");
	mock.timers.tick(LONG_PRESS_MS);
	assert.deepEqual(calendarOn, [], "b's hold opens nothing now");
});

test("removing the last key stops the probe reading all-day events", () => {
	row(2);
	keys.remove("k0");
	assert.equal(store.reach.get("all-day"), 1);
	keys.remove("k1");
	assert.equal(store.reach.get("all-day"), 0);
});

test("the ring's sides stop as far from the dots as the dots are apart, with round ends", () => {
	const svg = allDaySvg({ kind: "day", label: "Today", today: true, date: 9, event: allDay("a", 0, 0, "A"), index: 0, count: 3, before: 0, after: 0, stale: false });
	const ends = [...svg.matchAll(/<path d="M5 ([\d.]+) V([\d.]+)" stroke="#2a2e36" stroke-width="6" stroke-linecap="round"\/>/g)].map((m) => [Number(m[1]), Number(m[2])]);
	// Dots at 60, 72, 84 (radius 3): 6 apart, edge to edge. The upper side's cap reaches to 51, the lower's from 93.
	assert.deepEqual(ends, [[26, 48], [96, 118]]);
});

test("a busy day's sides go dot, dash, dot, a dot sliding down the dash for the ones between", () => {
	const sides = (index: number, count: number): string => {
		const svg = allDaySvg({ kind: "day", label: "Today", today: true, date: 9, event: allDay("a", 0, 0, "A"), index, count, before: 0, after: 0, stale: false });
		const dots = [...svg.matchAll(/<circle cx="5" cy="([\d.]+)" r="3" fill="([^"]+)"/g)];
		const dash = /<path d="M5 ([\d.]+) V([\d.]+)" stroke="(#c9ced6|#5b626d)"/.exec(svg);
		const lit = (c: string | undefined): string => (c === "#c9ced6" ? "x" : "o");
		if (!dash) return dots.map((d) => lit(d[2])).join("");
		assert.equal(dash[3], "#5b626d", "the dash stays grey");
		// The end dots, then where along the dash the sliding dot is, 0 to 1.
		const [from, to] = [Number(dash[1]), Number(dash[2])];
		const slider = dots.find((d) => Number(d[1]) >= from && Number(d[1]) <= to);
		const along = slider ? ((Number(slider[1]) - from) / (to - from)).toFixed(1) : "-";
		return `${lit(dots[0]![2])} ${along} ${lit(dots.at(-1)![2])}`;
	};
	assert.equal(sides(6, 7), "oooooox", "seven still fit as dots");
	// Twelve: ten between the first and last, the dot sliding down the dash.
	assert.deepEqual([0, 1, 6, 10, 11].map((i) => sides(i, 12)), ["x - o", "o 0.0 o", "o 0.6 o", "o 1.0 o", "o - x"]);
	// The end dots sit where the outermost of seven do.
	const at = (count: number): number[] =>
		[...allDaySvg({ kind: "day", label: "Today", today: true, date: 9, event: allDay("a", 0, 0, "A"), index: 0, count, before: 0, after: 0, stale: false })
			.matchAll(/<circle cx="5" cy="([\d.]+)"/g)].map((m) => Number(m[1]));
	const seven = at(7);
	assert.deepEqual(at(12), [seven[0], seven[6]]);
});
