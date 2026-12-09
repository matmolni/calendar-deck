import { type AllDayEvent, type Config, isUnsure, SAMPLE_CALENDAR } from "./store.js";

/**
 * Days for the All-Day keys: which local day a key stands for, what it is
 * called, and which all-day events fall on it. Local time throughout (the
 * plugin runs on the Mac whose calendar it reads), so a day is midnight to
 * midnight on the wall clock, 23 or 25 hours long across a clock change.
 */

const DAY_MS = 86_400_000;

/** Local midnight `offset` days from the day `nowMs` falls on, epoch ms. */
export function dayStartMs(nowMs: number, offset = 0): number {
	const d = new Date(nowMs);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() + offset);
	return d.getTime();
}

/** Whole days from one local midnight to another, rounding off a clock change's hour. */
function daysBetween(fromMs: number, toMs: number): number {
	return Math.round((toMs - fromMs) / DAY_MS);
}

/**
 * What a key standing for the day `offset` days from today is called: Today,
 * Tomorrow, then the weekday; from a week out, when a weekday name would
 * repeat, the short weekday with the date ("Wed 16").
 */
export function dayLabel(dayMs: number, offset: number): string {
	if (offset === 0) return "Today";
	if (offset === 1) return "Tomorrow";
	const date = new Date(dayMs);
	if (offset < 7) return new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(date);
	return `${new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(date)} ${date.getDate()}`;
}

/**
 * The all-day events a key may show: declined invitations dropped, narrowed
 * to its calendars (the probe reads the union of every key's), and the same
 * event on several calendars once. "Free" is not filtered: holidays and
 * birthdays are mostly marked free, and they are what these keys are for.
 */
export function shapeAllDay(raw: readonly AllDayEvent[], cfg: Pick<Config, "calendarIds" | "dedupe">): AllDayEvent[] {
	let kept = raw.filter((e) => e.rsvp !== "declined");
	if (cfg.calendarIds.length > 0) {
		const wanted = new Set(cfg.calendarIds);
		kept = kept.filter((e) => wanted.has(e.calId) || e.calId === SAMPLE_CALENDAR);
	}
	if (!cfg.dedupe) return [...kept];
	const byKey = new Map<string, AllDayEvent>();
	for (const e of kept) {
		const key = `${e.start}|${e.title.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
		const hit = byKey.get(key);
		// An answered copy outranks an unsure one, as for timed events.
		if (!hit) byKey.set(key, { ...e });
		else if (isUnsure(hit) && !isUnsure(e)) hit.rsvp = e.rsvp;
	}
	return [...byKey.values()];
}

/**
 * The events on the local day starting at `dayMs`: everything that overlaps
 * it, so an event spanning several days shows on each of them. Ones that
 * began on an earlier day come first, then by title.
 */
export function eventsOnDay(events: readonly AllDayEvent[], dayMs: number): AllDayEvent[] {
	const nextMs = dayStartMs(dayMs, 1);
	return events
		.filter((e) => {
			const start = e.start * 1000;
			const end = Math.max(e.end * 1000, start + 1);
			return start < nextMs && end > dayMs;
		})
		.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

/** How many days the event runs before the day shown, and after it: 0 and 0 for a one-day event. */
export function spanAround(e: AllDayEvent, dayMs: number): { before: number; after: number } {
	const firstMs = dayStartMs(e.start * 1000);
	const lastMs = dayStartMs(Math.max(e.end * 1000 - 1, e.start * 1000));
	return { before: Math.max(0, daysBetween(firstMs, dayMs)), after: Math.max(0, daysBetween(dayMs, lastMs)) };
}
