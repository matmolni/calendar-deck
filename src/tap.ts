import { type Config, type RawEvent, SAMPLE_CALENDAR } from "./calendar/store.js";
import { loggable } from "./links.js";
import type { System } from "./system.js";

/**
 * What a tap opens, for keys (a tap) and dials (a tap on the touch strip)
 * alike: the default calendar app on the event shown, or what the tapAction
 * setting names instead.
 */
export type TapDeps = {
	system: System;
	/** streamDeck.system.openUrl: the host opens web pages. */
	openUrl(url: string): Promise<void>;
	log: { error(message: string): void; info(message: string): void };
};

/**
 * The dial's gesture hints in Stream Deck. The touch hint follows the tap
 * setting; a field left out is not shown, so "nothing" shows none.
 */
export function dialTriggers(
	cfg: Pick<Config, "tapAction" | "tapApp" | "tapUrl">,
): { rotate: string; push: string; touch?: string } {
	const base = { rotate: "Browse events", push: "Join meeting" };
	switch (cfg.tapAction) {
		case "none":
			return base;
		case "app":
			if (cfg.tapApp.trim()) return { ...base, touch: "Open app" };
			break;
		case "url":
			if (tapLink(cfg.tapUrl)) return { ...base, touch: "Open link" };
			break;
	}
	return { ...base, touch: "Open calendar" };
}

/**
 * Open what `cfg` says a tap opens. Null when it opens nothing (tapAction
 * "none"); otherwise false once it is clear the app it names is missing.
 */
export function runTap(
	cfg: Pick<Config, "tapAction" | "tapApp" | "tapUrl">,
	shown: Pick<RawEvent, "id" | "calId" | "recurring" | "title"> | undefined,
	{ system, openUrl, log }: TapDeps,
): Promise<boolean> | null {
	const app = cfg.tapApp.trim();
	const url = tapLink(cfg.tapUrl);
	switch (cfg.tapAction) {
		case "none":
			return null;
		case "app":
			if (!app) break;
			log.info(`tap: opening ${app}`);
			return system.launchApp(app);
		case "url":
			if (!url) break;
			log.info(`tap: opening ${loggable(url)}`);
			// Web links through Stream Deck; app links through macOS, which knows their apps.
			if (!/^https?:/i.test(url)) return system.openApp(url);
			return openUrl(url).then(
				() => true,
				(err) => {
					log.error(`open ${loggable(url)} failed: ${err}`);
					return true; // the browser, not an app, is what failed
				},
			);
	}
	// The calendar app, also for an app or link left blank.
	const eventId = shown && calendarEventId(shown);
	log.info(`tap: opening the calendar app${eventId ? " on the event shown" : ""}`);
	system.openCalendar(eventId);
	return Promise.resolve(true);
}

/** A link from settings, with https:// assumed when it has no scheme; "" when blank. */
export function tapLink(raw: string): string {
	const url = raw.trim();
	if (!url) return "";
	return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

/**
 * The event Calendar can be opened on, if it can: its link (calendarEventUrl)
 * reaches a one-off event, and one occurrence of a repeating event only when
 * that occurrence was changed on its own, which gives it an id ending in
 * /RID=. For any other occurrence Calendar shows the series' first one, so
 * those open no event at all. Sample events have no real id.
 */
export function calendarEventId(e: Pick<RawEvent, "id" | "calId" | "recurring">): string | undefined {
	if (e.calId === SAMPLE_CALENDAR || !e.id) return undefined;
	if (e.recurring && !/\/RID=\d+$/.test(e.id)) return undefined;
	return e.id;
}
