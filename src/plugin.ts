import streamDeck from "@elgato/streamdeck";
import { fileURLToPath } from "node:url";
import { NextEventDial } from "./actions/next-event-dial.js";
import { NextEventKey } from "./actions/next-event-key.js";
import { Announcer } from "./announce.js";
import { CalendarStore, type MergedEvent, SAMPLE_CALENDAR } from "./calendar/store.js";
import { KeyController } from "./keys/controller.js";
import { openMeetingLink } from "./links.js";
import { macSystem } from "./system.js";

streamDeck.logger.setLevel("debug");

// Resolve the JXA out of the plugin bundle, not out of cwd. rollup writes
// bin/plugin.js next to a package.json, so import.meta.url is valid here.
const scriptPath = fileURLToPath(new URL("../scripts/calendar.js", import.meta.url));

const store = new CalendarStore(scriptPath, streamDeck.logger);
store.start();

const system = macSystem(streamDeck.logger);
const announcer = new Announcer();

const calendarDeck = new NextEventDial(store, system, announcer);
streamDeck.actions.registerAction(calendarDeck);

const keys = new KeyController({
	store,
	system,
	announcer,
	openUrl: (url) => openMeetingLink(url, (web) => streamDeck.system.openUrl(web), system),
	log: streamDeck.logger,
});
streamDeck.actions.registerAction(new NextEventKey(keys, store, system));

// The authoritative wake signal: a timer that fired late or early renders
// correct values either way, but the cache still needs a forced probe.
streamDeck.system.onSystemDidWakeUp(() => {
	streamDeck.logger.info("system woke up — forcing a probe");
	void store.refresh("wake");
});

/**
 * Dev harness. One-way deep links need no registration, so every render state
 * is a one-command check on real hardware:
 *   open "streamdeck://plugins/message/com.matmolni.calendar-deck/fixture=imminent"
 */
streamDeck.system.onDidReceiveDeepLink((ev) => {
	const [key, value] = ev.url.path.replace(/^\//, "").split("=");
	streamDeck.logger.info(`deep link: ${key}=${value}`);
	if (key === "clock" && value) {
		const m = /^([+-])(\d{2}):(\d{2}):(\d{2})$/.exec(value);
		if (m) {
			const sign = m[1] === "-" ? -1 : 1;
			const ms = (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])) * 1000;
			store.setClockOffset(sign * ms);
		} else if (value === "reset") {
			store.setClockOffset(0);
		}
		return;
	}
	if (key === "dump") {
		// What the dial is actually working with, including which events are
		// already running — the single most useful thing when the order on the
		// strip is not what was expected.
		const st = store.getState();
		const now = Date.now();
		streamDeck.logger.info(`state=${st.kind} tz=${st.tz} events=${st.events.length} (unfiltered union)`);
		for (const line of calendarDeck.describe()) streamDeck.logger.info(line);
		for (const k of keys.describe()) {
			const what = k.view.kind === "event" ? `"${k.view.event.title}"` : k.view.kind;
			streamDeck.logger.info(`  key ${k.id.slice(0, 8)} slot=${k.slot} ${what}`);
		}
		st.events.slice(0, 12).forEach((e, i) => {
			const startsIn = Math.round((e.start * 1000 - now) / 60_000);
			const running = e.start * 1000 <= now && now < e.end * 1000;
			const clock = new Intl.DateTimeFormat("en-GB", {
				hour: "2-digit",
				minute: "2-digit",
				hour12: false,
				timeZone: st.tz,
			}).format(new Date(e.start * 1000));
			streamDeck.logger.info(
				`  [${i}] ${clock} ${running ? "RUNNING" : `in ${startsIn}min`} ×${e.mergedCount} "${e.title}" (${e.calName}) rsvp=${e.rsvp ?? "?"}`,
			);
		});
		return;
	}
	if (key === "migrate") {
		void calendarDeck.adoptLegacySettings().then((msg) => streamDeck.logger.info(msg));
		return;
	}
	if (key === "fixture" && value) applyFixture(value);
	if (key === "scroll" && value) {
		// scroll=<stepMs> or scroll=<stepMs>,<holdMs>; tune on the hardware
		// without a rebuild, since how fast the strip can redraw is not
		// documented and cannot be judged from the build machine.
		const [stepMs, holdMs] = value.split(",").map(Number);
		const timing = calendarDeck.setTitleTiming({
			...(Number.isFinite(stepMs) && stepMs > 0 ? { stepMs } : {}),
			...(Number.isFinite(holdMs) && holdMs >= 0 ? { holdMs } : {}),
		});
		streamDeck.logger.info(`title scroll: step=${timing.stepMs}ms hold=${timing.holdMs}ms`);
	}
});

function applyFixture(name: string): void {
	const nowSec = Math.round(Date.now() / 1000);
	// Local midnight, as the probe reports it: a UTC midnight puts "tomorrow"
	// on the wrong day for anyone east or west of Greenwich.
	const midnight = (sec: number): number => {
		const d = new Date(sec * 1000);
		d.setHours(0, 0, 0, 0);
		return Math.round(d.getTime() / 1000);
	};
	const todayStart = midnight(nowSec);
	const fake = (offsetSec: number, title: string, mergedCount = 1, link = false, over: Partial<MergedEvent> = {}) => ({
		id: `fixture-${offsetSec}`,
		title,
		start: nowSec + offsetSec,
		end: nowSec + offsetSec + 1800,
		dayStart: midnight(nowSec + offsetSec),
		availability: 0 as const,
		status: 1 as const,
		calId: SAMPLE_CALENDAR,
		calName: "Fixture",
		location: "/TestRoom",
		urls: link ? ["https://teams.microsoft.com/l/meetup-join/19%3afixture%40thread.v2/0"] : [],
		mergedCount,
		...over,
	});

	switch (name) {
		case "imminent":
			store.injectState({
				kind: "ready",
				stale: false,
				tz: "Europe/Berlin",
				todayStart,
				lastProbeAt: Date.now(),
				events: [fake(270, "Sprint Review", 8, true), fake(7_200, "1:1 with Lead"), fake(90_000, "Community Meetup")],
			});
			break;
		case "final":
			// Starts in 20 s: keys flash for its last 10 s, then it runs. The rest
			// of the row shows the orange, blue and grey bands.
			store.injectState({
				kind: "ready",
				stale: false,
				tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
				todayStart,
				lastProbeAt: Date.now(),
				events: [
					fake(20, "Sprint Review", 1, true),
					fake(480, "Design Crit"),
					fake(2_700, "1:1 with Lead"),
					fake(7_200, "Planning"),
				],
			});
			break;
		case "sequence":
			// One event per urgency band, for a row of keys: red, yellow, grey, tomorrow.
			store.injectState({
				kind: "ready",
				stale: false,
				tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
				todayStart,
				lastProbeAt: Date.now(),
				events: [
					fake(90, "Sprint Review", 1, true),
					fake(1_800, "Design Crit"),
					fake(7_200, "1:1 with Lead"),
					fake(90_000, "Community Meetup"),
				],
			});
			break;
		case "overlap":
			// Four events running at once (one not answered) and a "maybe" later:
			// a row of three keys runs out of room, so its last key says +1.
			store.injectState({
				kind: "ready",
				stale: false,
				tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
				todayStart,
				lastProbeAt: Date.now(),
				events: [
					fake(-1_200, "Ops Daily", 1, true),
					fake(-600, "Vendor Call", 1, false, { rsvp: "pending" }),
					fake(-300, "Interview"),
					fake(-60, "Release Sync"),
					fake(1_800, "Design Crit", 1, false, { rsvp: "tentative" }),
					fake(2_400, "Board Prep", 1, false, { rsvp: "declined" }),
				],
			});
			break;
		case "invites":
			// Invitations not yet accepted, in every urgency band, and a declined
			// one that must not show.
			store.injectState({
				kind: "ready",
				stale: false,
				tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
				todayStart,
				lastProbeAt: Date.now(),
				events: [
					fake(-300, "Vendor Call", 1, true, { rsvp: "pending" }),
					fake(90, "Sprint Review", 1, true, { rsvp: "tentative" }),
					fake(1_500, "Design Crit", 1, false, { rsvp: "pending" }),
					fake(1_600, "Board Prep", 1, false, { rsvp: "declined" }),
					fake(7_200, "1:1 with Lead", 1, false, { rsvp: "tentative" }),
				],
			});
			break;
		case "starting":
			store.injectState({
				kind: "ready",
				stale: false,
				tz: "Europe/Berlin",
				todayStart,
				lastProbeAt: Date.now(),
				events: [fake(-5, "Sprint Review", 8, true), fake(3_600, "1:1 with Lead")],
			});
			break;
		case "running":
			store.injectState({
				kind: "ready",
				stale: false,
				tz: "Europe/Berlin",
				todayStart,
				lastProbeAt: Date.now(),
				events: [fake(-600, "Ops Daily", 1, true), fake(5_400, "Refinement")],
			});
			break;
		case "empty":
			store.injectState({ kind: "empty", events: [], stale: false, widened: true });
			break;
		case "denied":
			store.injectState({ kind: "denied", events: [], stale: false });
			break;
		case "consent":
			store.injectState({ kind: "needs-consent", events: [], stale: false });
			break;
		case "probe-error":
			store.injectState({ kind: "error", events: [], stale: true, error: "fixture" });
			break;
		case "stale":
			store.injectState({
				kind: "ready",
				stale: true,
				tz: "Europe/Berlin",
				todayStart,
				lastProbeAt: Date.now() - 600_000,
				events: [fake(1_500, "Sprint Review", 8)],
			});
			break;
		case "live":
			void store.releaseFixture();
			break;
	}
}

await streamDeck.connect();
