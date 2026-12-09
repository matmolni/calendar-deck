import type { FeedbackPayload } from "@elgato/streamdeck";
import { type CalendarState, isUnsure, type MergedEvent } from "../calendar/store.js";
import {
	BAND_EDGES_MS,
	BLINK_HALF_MS,
	blinkLit,
	clockLabel,
	FINAL_MS,
	formatCountdown,
	labelChangeMs,
	urgency,
	urgencyFill,
	type Urgency,
} from "./timing.js";

export { formatCountdown, urgencyFill } from "./timing.js";

/** What setFeedback accepts for our layout's six keys. */
export type Feedback = FeedbackPayload;

const DIM = "#9aa0a8";
const MUTED = "#8a8f98";
const BAR_BG = "#2a2d33";
const BAR_GREY = "#55595f";

type Band = { text: string; fill: string };

/** More than an hour out: grey, and the bar stays empty. */
const BAND_LATER: Band = { text: "#c9ced6", fill: BAR_GREY };
const BAND_CALM: Band = { text: "#e6e9ef", fill: "#4a90d9" };
const BAND_SOON: Band = { text: "#ffd45e", fill: "#e8b23a" };
const BAND_NEAR: Band = { text: "#ff8c42", fill: "#ff8c42" };
const BAND_IMMINENT: Band = { text: "#ff5555", fill: "#ff5555" };
const BAND_RUNNING: Band = { text: "#5ad17a", fill: "#3a7d4e" };

const BANDS: Record<Urgency, Band> = {
	later: BAND_LATER,
	calm: BAND_CALM,
	soon: BAND_SOON,
	near: BAND_NEAR,
	imminent: BAND_IMMINENT,
	running: BAND_RUNNING,
};

function band(msUntil: number, running: boolean): Band {
	return BANDS[urgency(msUntil, running)];
}

/**
 * How long the backdrop stays lit after an event starts. Solid, not blinking:
 * "it has started" does not need motion to be noticed. The last seconds
 * before a start do blink it (see `blink` in buildFeedback), which only
 * toggles the backdrop's `enabled` and the countdown's colour, never the image.
 */
export const SIGNAL_MS = 2 * 60 * 1000;
const SIGNAL_FILL = "#b3261e";
const SIGNAL_BAR_BG = "#5e1410";

/**
 * The backdrop lights up for the first two minutes after an event starts. Only
 * for the event that is actually next — while browsing, a red canvas would say
 * "this is happening now" about something you are merely looking at.
 *
 * Only `enabled` is toggled: the image itself lives in the layout, because a raw
 * SVG string is rejected as a pixmap value ("invalid image or file not found")
 * and a rejected value fails the whole feedback update, freezing every cell.
 */
export function signalCanvas(msUntil: number, browsing: boolean, stale: boolean): { enabled: boolean } {
	const lit = !browsing && !stale && msUntil <= 0 && msUntil > -SIGNAL_MS;
	return { enabled: lit };
}

/** The evtitle cell, from layouts/next-event.json. */
const TITLE_WIDTH_PX = 192;
const TITLE_FONT_PX = 18;

/**
 * Long titles scroll: hold at the head, run to the end, hold, run back.
 *
 * The rate is deliberately tunable at runtime (see the `scroll=` deep link),
 * because how much the touch strip can take is not documented and not something
 * that can be judged from here. With per-cell updates a scrolling title changes
 * exactly one layout cell per frame, which is what makes this affordable at all.
 */
export type TitleTiming = {
	/** Pause at each end, in ms. */
	holdMs: number;
	/** Time per character step, in ms. */
	stepMs: number;
};

export const DEFAULT_TITLE_TIMING: TitleTiming = { holdMs: 2_500, stepMs: 180 };

/**
 * Approximate advance widths in em, calibrated against NSFont measurements of
 * the system font at 18px / weight 600 (the strip's actual font):
 * "Prompt Engineering Sync" → model 210px vs measured 212, 25×"W" → 428 vs 435,
 * "Sprint Review" → 118 vs 115. Good to a few percent, which is all the
 * character-stepping marquee needs.
 */
const EM_NARROW = 0.25; // i l I j . , : ; ' ! | space
const EM_THIN = 0.35; // r f t ( ) [ ] / \\ -
const EM_WIDE = 0.95; // W M m w @ %
const EM_UPPER = 0.7;
const EM_DEFAULT = 0.55;

function charEm(ch: string): number {
	if ("ilIj.,:;'!| ".includes(ch)) return EM_NARROW;
	if ("rft()[]/\\-".includes(ch)) return EM_THIN;
	if ("WMmw@%".includes(ch)) return EM_WIDE;
	if (ch >= "A" && ch <= "Z") return EM_UPPER;
	return EM_DEFAULT;
}

/** Estimated rendered width in pixels at the title's font size. */
export function textWidth(text: string, fontPx = TITLE_FONT_PX): number {
	let em = 0;
	for (const ch of text) em += charEm(ch);
	return em * fontPx;
}

export type TitleWindow = {
	/** The title sliced from the left; the layout clips the right edge. */
	text: string;
	/** Milliseconds until the slice changes, so the tick can stay lazy. */
	nextChangeMs: number;
};

/** How far left the title must travel before its end is fully visible. */
export function titleTravel(text: string, widthPx = TITLE_WIDTH_PX): number {
	if (textWidth(text) <= widthPx) return 0;
	let offset = 0;
	while (offset < text.length && textWidth(text.slice(offset)) > widthPx) offset++;
	return offset;
}

/**
 * Where a scrolling title sits at `phaseMs` into its cycle: hold at the head,
 * step to the end, hold, step back. Pure, so the caller owns the phase — the
 * action anchors it per dial and resets it when the shown event changes, so a
 * title always starts at its beginning.
 */
export function titleWindow(
	text: string,
	phaseMs: number,
	timing: TitleTiming = DEFAULT_TITLE_TIMING,
	widthPx = TITLE_WIDTH_PX,
): TitleWindow {
	const maxOffset = titleTravel(text, widthPx);
	if (maxOffset === 0) return { text, nextChangeMs: Number.POSITIVE_INFINITY };

	const { holdMs, stepMs } = timing;
	const travel = maxOffset * stepMs;
	const cycle = 2 * (holdMs + travel);
	const t = ((phaseMs % cycle) + cycle) % cycle;

	let offset: number;
	let nextChangeMs: number;
	if (t < holdMs) {
		offset = 0;
		nextChangeMs = holdMs - t;
	} else if (t < holdMs + travel) {
		const k = t - holdMs;
		offset = Math.floor(k / stepMs) + 1;
		nextChangeMs = stepMs - (k % stepMs);
	} else if (t < 2 * holdMs + travel) {
		offset = maxOffset;
		nextChangeMs = 2 * holdMs + travel - t;
	} else {
		const k = t - (2 * holdMs + travel);
		offset = maxOffset - (Math.floor(k / stepMs) + 1);
		nextChangeMs = stepMs - (k % stepMs);
	}

	return { text: text.slice(Math.max(0, Math.min(maxOffset, offset))), nextChangeMs };
}

/** Hides the bar and leaves the value cells empty. */
function barOff(): Feedback {
	return { urgency: { enabled: false } };
}

function message(ctx: string, title: string, opts: Partial<Feedback> = {}): Feedback {
	return {
		unsure: { enabled: false },
		canvas: { enabled: false },
		ctx: { value: ctx, color: MUTED },
		page: { value: "" },
		evtitle: { value: title, color: "#ffffff" },
		countdown: { value: "" },
		clock: { value: "" },
		...barOff(),
		...opts,
	};
}

/**
 * The small line above the title: calendar name, how many copies merged,
 * "Maybe" for an invitation you said maybe to and "Invite" for one not
 * answered yet, and "Stale" when the calendar could not be read just now.
 */
function titleFor(ev: MergedEvent, stale: boolean): string {
	const prefix = ev.mergedCount > 1 ? `×${ev.mergedCount} ` : "";
	const unsure = ev.rsvp === "tentative" ? "Maybe · " : ev.rsvp === "pending" ? "Invite · " : "";
	return `${stale ? "Stale · " : ""}${unsure}${prefix}${ev.calName}`.slice(0, 24);
}

/**
 * The whole render decision, pure: state plus a resolved index plus the clock
 * in, one setFeedback payload out. No I/O, so it unit-tests with a fake clock.
 */
export function buildFeedback(
	state: CalendarState,
	index: number,
	now: number,
	titlePhaseMs: number = now,
	timing: TitleTiming = DEFAULT_TITLE_TIMING,
	blink = false,
): Feedback {
	switch (state.kind) {
		case "booting":
			return message("Calendar", "Loading…", { countdown: { value: "--", color: DIM } });
		case "needs-consent":
			return message("Calendar", "Press to allow access");
		case "requesting":
			return message("Calendar", "Approve in the dialog…", { countdown: { value: "…", color: DIM } });
		case "denied":
			return message("No access", "Calendar access denied", {
				ctx: { value: "No access", color: "#e8b23a" },
				clock: { value: "Press to fix", color: MUTED },
			});
		case "no-calendars":
			return message("Calendar", "No calendars chosen", {
				clock: { value: "Settings →", color: MUTED },
			});
		case "misconfigured":
			return message("Plugin error", "Script missing");
		case "empty":
			return message("Calendar", "No upcoming events", {
				clock: { value: state.widened ? "next 35 d" : "next 7 d", color: MUTED },
				urgency: { enabled: true, value: 0, bar_fill_c: BAR_GREY, bar_bg_c: BAR_BG },
			});
		case "error":
			if (state.events.length === 0) {
				return message("Calendar ⚠", "Calendar unavailable", {
					clock: { value: "retrying…", color: MUTED },
				});
			}
			break;
	}

	const ev = state.events[index];
	if (!ev) {
		return message("Calendar", "No upcoming events", {
			urgency: { enabled: true, value: 0, bar_fill_c: BAR_GREY, bar_bg_c: BAR_BG },
		});
	}

	const startMs = ev.start * 1000;
	const endMs = ev.end * 1000;
	const msUntil = startMs - now;
	const running = msUntil <= 0 && now < endMs;
	const dayOffset = Math.round((ev.dayStart - state.todayStart) / 86_400);
	const browsing = index > 0;

	// Paged away from the next event, force the calm palette: red must keep
	// meaning "your next thing is imminent", not "the thing you're browsing is".
	const later = urgency(msUntil, running) === "later";
	const colors = state.stale
		? { text: DIM, fill: BAR_GREY }
		: browsing
			? later
				? BAND_LATER
				: BAND_CALM
			: band(msUntil, running);

	const countdown = formatCountdown(msUntil, running, dayOffset);
	const clock = running
		? `→ ${clockLabel(ev.end, state.tz, false)}`
		: clockLabel(ev.start, state.tz, dayOffset >= 2);

	// The last seconds before the next event: the red backdrop blinks at 2 Hz.
	const blinking = blink && !browsing && !state.stale && !running && msUntil > 0 && msUntil <= FINAL_MS;
	const started = signalCanvas(msUntil, browsing, state.stale);
	const signal = { enabled: started.enabled || (blinking && blinkLit(now)) };

	return {
		// Pinstripes, as on the keys: an invitation you said maybe to or have not answered.
		unsure: { enabled: isUnsure(ev) },
		canvas: signal,
		ctx: { value: titleFor(ev, state.stale), color: signal.enabled ? "#f2d4d2" : MUTED },
		page: {
			value: browsing ? `${index + 1}/${state.events.length}` : "NEXT",
			color: MUTED,
		},
		evtitle: { value: titleWindow(ev.title, titlePhaseMs, timing).text, color: state.stale ? DIM : "#ffffff" },
		countdown: { value: countdown, color: signal.enabled ? "#ffffff" : colors.text },
		clock: { value: clock, color: signal.enabled ? "#f2d4d2" : state.stale ? DIM : "#c9ced6" },
		urgency: {
			enabled: true,
			value: Math.round(urgencyFill(msUntil, running, startMs, endMs, now)),
			bar_fill_c: signal.enabled ? SIGNAL_FILL : colors.fill,
			bar_bg_c: signal.enabled ? SIGNAL_BAR_BG : BAR_BG,
		},
	};
}

/**
 * How long until the rendered string could next change. Keeps a 1s tick cheap:
 * the payload diff suppresses most sends anyway, but there is no reason to wake
 * every second for a countdown reading "in 4 days".
 */
export function tickInterval(
	state: CalendarState,
	index: number,
	now: number,
	titlePhaseMs: number = now,
	timing: TitleTiming = DEFAULT_TITLE_TIMING,
	blink = false,
): number {
	const ev = state.events[index];
	if (!ev) return 60_000;
	const msUntil = ev.start * 1000 - now;
	const running = msUntil <= 0 && now < ev.end * 1000;
	const cadence = running || msUntil <= 10 * 60_000
		? 1_000
		: msUntil <= 60 * 60_000
			? 15_000
			: msUntil <= 10 * 3600_000
				? 60_000
				: 300_000;
	// On the moment the label or the colour changes, not up to a tick later.
	const edge = running ? undefined : BAND_EDGES_MS.find((ms) => msUntil > ms);
	const countdown = Math.min(
		cadence,
		labelChangeMs(msUntil, running, ev.end * 1000 - now, Math.round((ev.dayStart - state.todayStart) / 86_400)) + 20,
		edge === undefined ? Number.POSITIVE_INFINITY : msUntil - edge + 20,
		// Each half beat of the blink in the last seconds.
		blink && index === 0 && !running && msUntil > 0 && msUntil <= FINAL_MS
			? BLINK_HALF_MS - (now % BLINK_HALF_MS) + 5
			: Number.POSITIVE_INFINITY,
	);
	// A scrolling title must not be held back by a slow countdown tick.
	const title = titleWindow(ev.title, titlePhaseMs, timing).nextChangeMs;
	// Nor must the backdrop stay lit past its window.
	// msUntil is negative once the event has started, so the remaining lit time
	// is SIGNAL_MS + msUntil.
	const signalEnds = msUntil <= 0 && msUntil > -SIGNAL_MS ? SIGNAL_MS + msUntil : Number.POSITIVE_INFINITY;
	return Math.max(40, Math.min(countdown, title, signalEnds));
}

/**
 * Only the cells that actually changed. Rewriting every key on each update made
 * the whole layout redraw, which the strip shows as a flicker.
 */
export function feedbackDelta(next: Feedback, prev: Feedback | null): Feedback {
	if (!prev) return next;
	const delta: Feedback = {};
	for (const [key, value] of Object.entries(next)) {
		if (JSON.stringify(value) !== JSON.stringify(prev[key])) delta[key] = value;
	}
	return delta;
}
