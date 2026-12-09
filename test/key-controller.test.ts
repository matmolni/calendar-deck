import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { JsonObject } from "@elgato/utils";
import { Announcer } from "../src/announce.js";
import type { AuthStatus, CalendarState, MergedEvent } from "../src/calendar/store.js";
import { type KeyHandle, KeyController, LONG_PRESS_MS, type StoreLike } from "../src/keys/controller.js";
import { WEB_HOLD_MS } from "../src/links.js";
import { svgOf } from "../src/lib/svg.js";
import { calendarEventUrl, type System } from "../src/system.js";
import { calendarEventId, dialTriggers, tapLink } from "../src/tap.js";

const NOW = Date.parse("2026-03-02T10:00:00");

/** A title on a key, whether it fits one line or wraps over several. */
const titled = (title: string): RegExp =>
	new RegExp(`>${title.split(" ").join("(?: |</text><text[^>]*>)")}<`);
const TEAMS = "https://teams.microsoft.com/l/meetup-join/19%3atest%40thread.v2/0";

function ev(id: string, inMin: number, title: string, urls: string[] = []): MergedEvent {
	const start = Math.round(NOW / 1000) + inMin * 60;
	return {
		id,
		title,
		start,
		end: start + 1800,
		dayStart: Math.round(new Date(NOW).setHours(0, 0, 0, 0) / 1000),
		availability: 0,
		status: 1,
		calId: "work",
		calName: "Work",
		location: "",
		urls,
		mergedCount: 1,
	};
}

class FakeStore implements StoreLike {
	state: CalendarState = {
		kind: "ready",
		events: [ev("a", 25, "Standup", [TEAMS]), ev("b", 90, "Design Crit"), ev("c", 240, "Planning")],
		allDay: [],
		todayStart: Math.round(new Date(NOW).setHours(0, 0, 0, 0) / 1000),
		tz: "Europe/Budapest",
		stale: false,
		widened: false,
		lastProbeAt: NOW,
	};
	listeners = new Set<() => void>();
	accessRequests = 0;
	refreshes: string[] = [];
	getState = () => this.state;
	now = () => Date.now();
	onChange = (cb: () => void) => {
		this.listeners.add(cb);
		return { dispose: () => this.listeners.delete(cb) };
	};
	setSelection = () => {};
	dropSelection = () => {};
	setVisible = () => {};
	refresh = async (reason: string) => {
		this.refreshes.push(reason);
	};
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
let played: string[];
let opened: string[];
let calendarOpened: number;
/** The event each opening of the calendar app was asked to show. */
let calendarOn: (string | undefined)[];
/** Apps a tap launched by name, and whether the fake Mac has them. */
let launched: string[];
let privacy: string[];
/** App links the keys tried, and whether the fake Mac has the app. */
let apps: string[];
let appInstalled: boolean;
let keys: KeyController;

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
	store = new FakeStore();
	opened = [];
	played = [];
	calendarOpened = 0;
	calendarOn = [];
	launched = [];
	privacy = [];
	apps = [];
	appInstalled = false;
	const system: System = {
		open: (t) => privacy.push(t),
		openApp: async (url) => {
			apps.push(url);
			return appInstalled;
		},
		openCalendar: (eventId) => {
			calendarOpened++;
			calendarOn.push(eventId);
		},
		launchApp: async (name) => {
			launched.push(name);
			return appInstalled;
		},
		play: (name) => played.push(name),
	};
	keys = new KeyController({
		store,
		system,
		announcer: new Announcer(NOW),
		openUrl: async (url) => {
			opened.push(url);
		},
		log: { error: () => {}, info: () => {} },
		tick: false,
	});
});

afterEach(() => mock.timers.reset());

/** Lets pending promise callbacks run (hold() awaits the store). */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const configured = { configured: true, calendarIds: ["work"] };

test("three keys in a row show the next three events, in reading order", () => {
	const [k3, k1, k2] = [key(3), key(1), key(2)];
	keys.add("k3", k3, configured);
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	assert.match(k1.last(), />Standup</);
	assert.match(k2.last(), titled("Design Crit"));
	assert.match(k3.last(), titled("Planning"));
});

test("removing the first key moves the others up a place", () => {
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	keys.remove("k1");
	assert.match(k2.last(), />Standup</);
});

test("a key past the last event says there is nothing more", () => {
	const ks = [key(0), key(1), key(2), key(3)];
	ks.forEach((k, i) => keys.add(`k${i}`, k, configured));
	assert.match(ks[3]!.last(), />no more</);
});

test("a hold joins the meeting the moment it is long enough, before the key is let go", async () => {
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyDown("k");
	mock.timers.tick(LONG_PRESS_MS - 1);
	await settle();
	assert.deepEqual(opened, [], "not yet");
	mock.timers.tick(1);
	await settle();
	assert.deepEqual(opened, [TEAMS]);
	assert.match(k.last(), />JOINING</);
	keys.keyUp("k");
	await settle();
	assert.deepEqual(opened, [TEAMS], "the key-up after a hold does nothing");
});

test("a hold opens the meeting in its app when installed, and the browser only if held on", async () => {
	appInstalled = true;
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyDown("k");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	assert.deepEqual(apps, [TEAMS.replace("https://teams.microsoft.com", "msteams:")]);
	assert.deepEqual(opened, [], "the app took it");
	assert.match(k.last(), />JOINING</);
	mock.timers.tick(WEB_HOLD_MS - LONG_PRESS_MS - 1);
	await settle();
	assert.deepEqual(opened, []);
	mock.timers.tick(1);
	await settle();
	assert.deepEqual(opened, [TEAMS], "held on: the browser as well");
	assert.match(k.last(), />BROWSER</);
});

test("letting go before the long hold keeps the meeting in the app", async () => {
	appInstalled = true;
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyDown("k");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	keys.keyUp("k");
	mock.timers.tick(WEB_HOLD_MS);
	await settle();
	assert.equal(apps.length, 1);
	assert.deepEqual(opened, []);
});

test("without the app, the hold opens the browser once, however long it lasts", async () => {
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyDown("k");
	mock.timers.tick(WEB_HOLD_MS * 2);
	await settle();
	assert.equal(apps.length, 1, "the app was tried");
	assert.deepEqual(opened, [TEAMS]);
	assert.match(k.last(), />JOINING</);
});

/** A press released before the hold fires. */
const tapKey = async (id: string) => {
	keys.keyDown(id);
	mock.timers.tick(LONG_PRESS_MS / 2);
	keys.keyUp(id);
	mock.timers.tick(LONG_PRESS_MS * 2);
	await settle();
};

test("a tap opens the calendar app on the key's event, and joins nothing", async () => {
	const k = key(0);
	keys.add("k", k, configured);
	await tapKey("k");
	assert.deepEqual(calendarOn, ["a"]);
	assert.deepEqual(opened, []);
	assert.deepEqual(apps, [], "no meeting app was opened");
	assert.match(k.last(), />OPENING</);
});

test("a tap set to another app launches it, and says so when it is missing", async () => {
	const k = key(0);
	keys.add("k", k, { ...configured, tapAction: "app", tapApp: " Fantastical " });
	await tapKey("k");
	assert.deepEqual(launched, ["Fantastical"]);
	assert.equal(calendarOpened, 0);
	assert.match(k.last(), />NO APP</);
});

test("a tap set to a link opens web pages through Stream Deck and app links through macOS", async () => {
	const k = key(0);
	keys.add("k", k, { ...configured, tapAction: "url", tapUrl: "calendar.google.com" });
	await tapKey("k");
	assert.deepEqual(opened, ["https://calendar.google.com"]);
	keys.updateSettings("k", { ...configured, tapAction: "url", tapUrl: "x-fantastical3://show" });
	appInstalled = true;
	await tapKey("k");
	assert.deepEqual(apps, ["x-fantastical3://show"]);
	assert.equal(opened.length, 1);
	assert.equal(calendarOpened, 0);
});

test("a tap set to an app or link left blank opens the calendar app", async () => {
	keys.add("a", key(0), { ...configured, tapAction: "app", tapApp: "  " });
	keys.add("u", key(0, 1, "other"), { ...configured, tapAction: "url", tapUrl: "" });
	await tapKey("a");
	await tapKey("u");
	assert.equal(calendarOpened, 2);
	assert.deepEqual([launched, opened, apps], [[], [], []]);
});

test("a tap set to nothing does nothing, not even a redraw", async () => {
	const k = key(0);
	keys.add("k", k, { ...configured, tapAction: "none" });
	const before = k.images.length;
	await tapKey("k");
	assert.equal(calendarOpened, 0);
	assert.deepEqual(opened, []);
	assert.equal(k.images.length, before);
});

test("the tap setting goes to the whole row", async () => {
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	keys.updateSettings("k1", { ...configured, tapAction: "none" });
	await tapKey("k2");
	assert.equal(calendarOpened, 0);
});

test("tap links: https:// is assumed only without a scheme", () => {
	assert.equal(tapLink(" outlook.office.com/calendar "), "https://outlook.office.com/calendar");
	assert.equal(tapLink("http://intranet/cal"), "http://intranet/cal");
	assert.equal(tapLink("ms-outlook://"), "ms-outlook://");
	assert.equal(tapLink("   "), "");
});

test("holding a key whose event has no meeting link opens nothing and says NO LINK", async () => {
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	keys.keyDown("k2");
	mock.timers.tick(LONG_PRESS_MS * 2);
	await settle();
	assert.deepEqual([opened, apps], [[], []]);
	assert.equal(calendarOpened, 0);
	assert.match(k2.last(), />NO LINK</);
});

test("a tap on a key with no event opens the calendar app on nothing in particular", async () => {
	store.set({ events: [] });
	keys.add("k", key(0), configured);
	await tapKey("k");
	assert.deepEqual(calendarOn, [undefined]);
});

test("Calendar is opened on one-off events and on occurrences changed on their own only", () => {
	const at = (id: string, recurring?: boolean, calId = "work") => calendarEventId({ id, calId, recurring });
	assert.equal(at("CAL:8897C2EE"), "CAL:8897C2EE", "a one-off event");
	assert.equal(at("CAL:8897C2EE", false), "CAL:8897C2EE");
	// Calendar would show the series' first occurrence instead of this one.
	assert.equal(at("CAL:abc123_R20260105T090000@google.com", true), undefined);
	assert.equal(at("CAL:def456_R20260105T090000@google.com/RID=789000000", true), "CAL:def456_R20260105T090000@google.com/RID=789000000");
	assert.equal(at("sample-1", false, "fixture"), undefined, "a sample event has no real id");
	assert.equal(at("", false), undefined);
});

test("Calendar's event link keeps the id's separators and escapes what would end the path", () => {
	assert.equal(
		calendarEventUrl("CAL:def456_R20260105T090000@google.com/RID=789000000"),
		"ical://ekevent/CAL:def456_R20260105T090000@google.com/RID=789000000?method=show&options=more",
	);
	assert.equal(calendarEventUrl("a b?c#d"), "ical://ekevent/a%20b%3Fc%23d?method=show&options=more");
});

test("a key-up without its key-down (after a profile switch) is ignored", async () => {
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyUp("k");
	mock.timers.tick(LONG_PRESS_MS * 2);
	await settle();
	assert.deepEqual(opened, []);
});

test("without access, the first key asks to be held, and the hold asks macOS", async () => {
	store.state = { ...store.state, kind: "needs-consent", events: [] };
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	assert.match(k1.last(), />Hold to</);
	assert.doesNotMatch(k2.last(), />Hold to</, "only the first key explains");
	assert.doesNotMatch(k2.last(), />no more</, "and the rest do not claim there are no more events");
	keys.keyDown("k2");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	assert.equal(store.accessRequests, 1, "any key in the row can ask");
});

test("once access is denied, a hold opens Privacy settings", async () => {
	store.state = { ...store.state, kind: "denied", events: [] };
	const k = key(0);
	keys.add("k", k, configured);
	keys.keyDown("k");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	assert.equal(privacy.length, 1);
	assert.match(privacy[0]!, /Privacy_Calendars/);
});

test("an old calendar read is refreshed before joining", async () => {
	store.state = { ...store.state, lastProbeAt: NOW - 60_000 };
	const k = key(0);
	keys.add("k", k, configured);
	store.refreshes = [];
	keys.keyDown("k");
	mock.timers.tick(LONG_PRESS_MS);
	await settle();
	assert.deepEqual(store.refreshes, ["press"]);
	assert.deepEqual(opened, [TEAMS]);
});

test("unchanged keys are not sent again when the calendar reports no change", () => {
	const k = key(0);
	keys.add("k", k, configured);
	const before = k.images.length;
	store.set({});
	store.set({});
	assert.equal(k.images.length, before);
});

test("keys on another device count from the start again", () => {
	const [a, b] = [key(0), key(0, 0, "xl")];
	keys.add("a", a, configured);
	keys.add("b", b, configured);
	assert.match(b.last(), />Standup</);
});

test("changing a row's calendars changes every key in it, so the row stays one row", () => {
	const saved = new Map<string, JsonObject>();
	const tracked = (column: number, id: string): FakeKey => {
		const k = key(column);
		k.setSettings = async (s: JsonObject) => {
			saved.set(id, s);
		};
		return k;
	};
	const [k1, k2, k3] = [tracked(0, "k1"), tracked(1, "k2"), tracked(2, "k3")];
	const elsewhere = tracked(0, "home");
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	keys.add("k3", k3, configured);
	keys.add("home", { ...elsewhere, coordinates: { column: 0, row: 2 } }, { configured: true, calendarIds: ["home"] });
	assert.equal(keys.rowSize("k2"), 3);
	assert.equal(keys.rowSize("home"), 1);

	keys.applyCalendarsToRow("k2", ["work", "team"]);
	for (const id of ["k1", "k2", "k3"]) {
		assert.deepEqual(saved.get(id)?.calendarIds, ["work", "team"], id);
	}
	assert.equal(saved.has("home"), false, "a key in another row is left alone");
	assert.equal(keys.rowSize("k1"), 3, "still one row");
	assert.match(k2.last(), titled("Design Crit"), "and it still counts off in order");
});

/** A, running since 10 minutes ago, and B and C starting while it runs. */
function overlapping(): MergedEvent[] {
	const a = ev("a", -10, "Ops Daily", [TEAMS]);
	return [{ ...a, end: a.start + 3600 }, ev("b", 5, "Vendor Call"), ev("c", 5, "Interview")];
}

test("a single key keeps the running event, and says +N once others start alongside it", () => {
	store.state = { ...store.state, events: overlapping() };
	const k = key(0);
	keys.add("k", k, configured);
	assert.match(k.last(), titled("Ops Daily"));
	assert.doesNotMatch(k.last(), />\+\d</, "nothing else is running yet");

	mock.timers.tick(5 * 60_000);
	keys.render();
	assert.match(k.last(), titled("Ops Daily"), "the key does not switch on its own");
	assert.match(k.last(), />\+2</);
});

test("in a row, only the last key shows +N, and only for events no key has room for", () => {
	store.state = { ...store.state, events: overlapping() };
	mock.timers.tick(5 * 60_000);
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	assert.doesNotMatch(k1.last(), />\+\d</);
	assert.match(k2.last(), />\+1</);
	const k3 = key(2);
	keys.add("k3", k3, configured);
	assert.doesNotMatch(k2.last(), />\+\d</, "with a third key every event has one");
	assert.doesNotMatch(k3.last(), />\+\d</);
});

test("every start chimes, including one the key does not show, and starts together chime once", () => {
	store.state = { ...store.state, events: overlapping() };
	keys.add("k", key(0), { ...configured, sound: true, soundName: "Glass" });
	assert.deepEqual(played, [], "the running event started before the plugin");
	mock.timers.tick(5 * 60_000 + 1_000);
	keys.render();
	assert.deepEqual(played, ["Glass"], "B and C start together: one chime");
	keys.render();
	assert.deepEqual(played, ["Glass"], "and only once");
});

test("with running events hidden, a start still chimes", () => {
	store.state = { ...store.state, events: [ev("a", 1, "Standup")] };
	keys.add("k", key(0), { ...configured, sound: true, showRunning: false });
	mock.timers.tick(61_000);
	keys.render();
	assert.deepEqual(played, ["Ping"]);
});

test("a key placed next to a row takes the nearest key's settings and continues the row", () => {
	const saved: JsonObject[] = [];
	const [k1, k2] = [key(0), key(1)];
	keys.add("k1", k1, { ...configured, hideFree: false, soundName: "Glass" });
	keys.add("k2", k2, { ...configured, hideFree: false, soundName: "Glass" });
	const fresh = { ...key(2), setSettings: async (s: JsonObject) => void saved.push(s) };
	keys.add("k3", fresh, {});
	assert.equal(saved.length, 1, "its settings are saved with it");
	assert.equal(saved[0]?.hideFree, false);
	assert.equal(saved[0]?.soundName, "Glass");
	assert.deepEqual(keys.placement("k3"), { rowSize: 3, position: 3, pageSize: 3 });
	assert.match(fresh.last(), titled("Planning"), "it shows the third event");
});

test("a key placed on another device does not copy this one's", () => {
	keys.add("k1", key(0), { ...configured, hideFree: false });
	const saved: JsonObject[] = [];
	keys.add("xl", { ...key(0, 0, "xl"), setSettings: async (s: JsonObject) => void saved.push(s) }, {});
	assert.deepEqual(saved, []);
});

test("copying a key's settings to its page makes one row of every key on it", () => {
	const saved = new Map<string, JsonObject>();
	const tracked = (column: number, id: string, device = "deck"): FakeKey => {
		const k = key(column, 0, device);
		k.setSettings = async (s: JsonObject) => void saved.set(id, s);
		return k;
	};
	keys.add("k1", tracked(0, "k1"), configured);
	keys.add("k2", tracked(1, "k2"), configured);
	keys.add("k3", tracked(2, "k3"), { configured: true, calendarIds: ["home"], sound: false });
	keys.add("xl", tracked(0, "xl", "xl"), { configured: true, calendarIds: ["home"] });
	assert.deepEqual(keys.placement("k3"), { rowSize: 1, position: 1, pageSize: 3 });

	assert.equal(keys.syncPage("k1"), 2);
	assert.deepEqual(saved.get("k3")?.calendarIds, ["work"]);
	assert.equal(saved.get("k3")?.sound, true);
	assert.equal(saved.has("xl"), false, "a key on another device is left alone");
	assert.deepEqual(keys.placement("k3"), { rowSize: 3, position: 3, pageSize: 3 });
});

test("a filter or sound change on one key goes to its whole row, and the row stays one", () => {
	const saved = new Map<string, JsonObject>();
	const tracked = (column: number, id: string, row = 0): FakeKey => {
		const k = key(column, row);
		k.setSettings = async (s: JsonObject) => void saved.set(id, s);
		return k;
	};
	keys.add("k1", tracked(0, "k1"), configured);
	keys.add("k2", tracked(1, "k2"), configured);
	keys.add("k3", tracked(2, "k3"), configured);
	keys.add("home", tracked(0, "home", 2), { configured: true, calendarIds: ["home"] });

	keys.updateSettings("k2", { ...configured, hideFree: false, soundName: "Glass" });
	for (const id of ["k1", "k3"]) {
		assert.equal(saved.get(id)?.hideFree, false, id);
		assert.equal(saved.get(id)?.soundName, "Glass", id);
	}
	assert.equal(saved.has("home"), false, "another row is left alone");
	assert.equal(keys.rowSize("k2"), 3);
});

test("flashing is on by default, and turning it off on one key turns it off for its row", () => {
	const saved = new Map<string, JsonObject>();
	const tracked = (column: number, id: string): FakeKey => {
		const k = key(column);
		k.setSettings = async (s: JsonObject) => void saved.set(id, s);
		return k;
	};
	keys.add("k1", tracked(0, "k1"), configured);
	keys.add("k2", tracked(1, "k2"), configured);
	const blinks = () => keys.describe().map((d) => (d.view.kind === "event" ? d.view.blink === true : null));
	assert.deepEqual(blinks(), [true, true]);

	keys.updateSettings("k1", { ...configured, blink: false });
	assert.equal(saved.get("k2")?.blink, false);
	assert.deepEqual(blinks(), [false, false]);
	assert.equal(keys.rowSize("k1"), 2, "still one row");
});

test("calendars changed for one key only are not passed on", () => {
	const saved = new Map<string, JsonObject>();
	const [k1, k2] = [key(0), key(1)];
	k1.setSettings = async (s: JsonObject) => void saved.set("k1", s);
	keys.add("k1", k1, configured);
	keys.add("k2", k2, configured);
	keys.updateSettings("k2", { configured: true, calendarIds: ["home"] });
	assert.equal(saved.has("k1"), false);
	assert.equal(keys.rowSize("k1"), 1);
});

test("the dial's touch hint says what a tap on the strip opens", () => {
	const tap = (over: Partial<{ tapAction: "calendar" | "app" | "url" | "none"; tapApp: string; tapUrl: string }>) =>
		dialTriggers({ tapAction: "calendar", tapApp: "", tapUrl: "", ...over }).touch;
	assert.equal(tap({}), "Open calendar");
	assert.equal(tap({ tapAction: "app", tapApp: "/Applications/Fantastical.app" }), "Open app");
	assert.equal(tap({ tapAction: "app" }), "Open calendar", "no app picked yet");
	assert.equal(tap({ tapAction: "url", tapUrl: "calendar.google.com" }), "Open link");
	assert.equal(tap({ tapAction: "none" }), undefined);
	assert.deepEqual(Object.keys(dialTriggers({ tapAction: "none", tapApp: "", tapUrl: "" })), ["rotate", "push"]);
});
