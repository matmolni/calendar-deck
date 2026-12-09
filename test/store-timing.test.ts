import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { Logger } from "@elgato/utils/logging";
import { CalendarStore, type Probe, type RawEvent } from "../src/calendar/store.js";

const NOW = Date.parse("2026-03-02T10:00:00Z");
const sec = (ms: number) => Math.round(ms / 1000);
const quiet = { info() {}, warn() {}, error() {}, debug() {}, trace() {} } as unknown as Logger;

function event(startInMin: number, minutes: number, over: Partial<RawEvent> = {}): RawEvent {
	const start = sec(NOW) + startInMin * 60;
	return {
		id: `e${startInMin}`,
		title: "Sprint Review",
		start,
		end: start + minutes * 60,
		dayStart: sec(Date.parse("2026-03-02T00:00:00Z")),
		availability: 0,
		status: 1,
		calId: "c1",
		calName: "Work",
		location: "",
		urls: [],
		...over,
	};
}

const read = (events: RawEvent[]): Probe => ({
	ok: true,
	mode: "query",
	status: 3,
	todayStart: sec(Date.parse("2026-03-02T00:00:00Z")),
	tomorrowStart: sec(Date.parse("2026-03-03T00:00:00Z")),
	tz: "UTC",
	widened: false,
	events,
	allDay: [],
	allDayDays: 0,
});

type Call = { mode: string; calendars?: string };

/** A store whose calendar script is `answer`, with every run recorded. */
function harness(answer: (mode: string) => Probe | Promise<Probe>) {
	const calls: Call[] = [];
	const store = new CalendarStore("/nowhere/calendar.js", quiet, async (mode, env) => {
		calls.push({ mode, calendars: env.CALX_CALENDARS });
		return answer(mode);
	});
	return { store, calls };
}

const flush = async () => {
	for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};
const advance = async (ms: number) => {
	mock.timers.tick(ms);
	await flush();
};

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW }));
afterEach(() => mock.timers.reset());

test("a read is one run of the calendar script, which checks access itself", async () => {
	const { store, calls } = harness(() => read([event(60, 30)]));
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	assert.deepEqual(calls.map((c) => c.mode), ["query"]);
	assert.equal(store.getState().kind, "ready");
});

test("keys appearing one by one do not use up the startup reads", async () => {
	const { store, calls } = harness(() => read([]));
	store.setSelection("k1", ["c1"]);
	for (const viewer of ["keys", "all-day", "dial", "keys", "dial"]) store.setVisible(true, viewer);
	await flush();
	assert.equal(calls.length, 1);
	await advance(5_000);
	assert.equal(calls.length, 2, "5 s later");
	await advance(20_000);
	assert.equal(calls.length, 3, "20 s after that");
	await advance(30_000);
	assert.equal(calls.length, 4, "30 s after that");
	await advance(120_000);
	assert.equal(calls.length, 4, "then the slow cadence of an empty calendar");
});

test("an event running now does not keep the fast cadence on", async () => {
	// Running since 10 min, for another 50; the next starts in 3 hours.
	const { store, calls } = harness(() => read([event(-10, 60), event(180, 30)]));
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	await advance(5_000);
	await advance(20_000);
	await advance(30_000);
	const afterBurst = calls.length;
	await advance(30_000);
	assert.equal(calls.length, afterBurst, "no read 30 s later");
	await advance(90_000);
	assert.equal(calls.length, afterBurst + 1, "the 2-minute cadence");
});

test("the next start within 15 minutes does turn the fast cadence on", async () => {
	const { store, calls } = harness(() => read([event(10, 30)]));
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	await advance(5_000);
	await advance(20_000);
	await advance(30_000);
	const afterBurst = calls.length;
	await advance(30_000);
	assert.equal(calls.length, afterBurst + 1);
});

test("calendars chosen while a read is running are read right after it", async () => {
	let release!: () => void;
	const first = new Promise<void>((resolve) => (release = resolve));
	const { store, calls } = harness(async () => {
		if (calls.length === 1) await first;
		return read([]);
	});
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	store.setSelection("k1", ["c1", "c2"]);
	release();
	await flush();
	assert.deepEqual(calls.map((c) => c.calendars), ["c1", "c1,c2"]);
});

test("losing calendar access forgets what was read, so nothing chimes from it", async () => {
	let access = true;
	const { store } = harness(() => (access ? read([event(1, 30)]) : { ok: false, mode: "query", status: 2, reason: "not-authorized" }));
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	assert.equal(store.getState().events.length, 1);
	access = false;
	await store.refresh("press");
	assert.equal(store.getState().kind, "denied");
	assert.deepEqual(store.getState().events, []);
});

test("with nothing on screen, nothing is read", async () => {
	const { store, calls } = harness(() => read([event(5, 30)]));
	store.setSelection("k1", ["c1"]);
	store.setVisible(true, "keys");
	await flush();
	store.dropSelection("k1");
	store.setVisible(false, "keys");
	const before = calls.length;
	await store.refresh("wake");
	await advance(6 * 3600_000);
	assert.equal(calls.length, before, "no cadence, boundary or midnight read, and waking up reads nothing");
});

test("with nothing ticked anywhere, no calendar is read", async () => {
	const { store, calls } = harness((mode) => (mode === "status" ? { ok: true, mode, status: 3 } : read([event(5, 30)])));
	store.setSelection("k1", []);
	store.setVisible(true, "keys");
	await flush();
	assert.deepEqual(calls.map((c) => c.mode), ["status"]);
	assert.equal(store.getState().kind, "no-calendars");
});
