/**
 * Time arithmetic shared by the dial strip and the keys: what the countdown
 * says, how urgent an event is, and how full the urgency gauge is. Pure, so
 * the two renderers can never disagree about when "soon" starts.
 */

export type Urgency = "later" | "calm" | "soon" | "near" | "imminent" | "running";

/** The countdown sweep: the ring and bar fill over the last hour before a start. */
const SWEEP_MS = 60 * 60_000;

/**
 * > 60 min later, 30–60 calm, 10–30 soon, 2–10 near, 0–2 imminent; running
 * once it has started.
 */
export function urgency(msUntil: number, running: boolean): Urgency {
	if (running) return "running";
	const mins = msUntil / 60_000;
	if (mins <= 2) return "imminent";
	if (mins <= 10) return "near";
	if (mins <= 30) return "soon";
	if (mins <= 60) return "calm";
	return "later";
}

/** The last stretch before a start, in which a key may flash. */
export const FINAL_MS = 10_000;
/** Half a flash: on for 250 ms, off for 250 ms, so 2 Hz. */
export const BLINK_HALF_MS = 250;

/** Whether a flashing key shows its lit phase at `now`; pure, so a render is repeatable. */
export function blinkLit(now: number): boolean {
	return Math.floor(now / BLINK_HALF_MS) % 2 === 0;
}

/**
 * Times before a start at which an event changes band or starts flashing,
 * latest first; the key timer wakes on each so a colour changes on time.
 */
export const BAND_EDGES_MS = [60 * 60_000, 30 * 60_000, 10 * 60_000, 2 * 60_000, FINAL_MS];

export function clockLabel(epochSeconds: number, tz: string, withWeekday: boolean): string {
	try {
		return new Intl.DateTimeFormat("en-GB", {
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
			timeZone: tz,
			...(withWeekday ? { weekday: "short" } : {}),
		}).format(new Date(epochSeconds * 1000));
	} catch {
		return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(
			new Date(epochSeconds * 1000),
		);
	}
}

/**
 * A time label in parts, so a key can colour the figure and grey the words:
 * "in" "25" "min", "1:05" "h" "left", or just "tomorrow". Every label reads
 * "in <figure><unit>" (or "<figure><unit> left"), whatever the magnitude: the
 * unit sits against the figure ("in 25min", "in 2:10h"), except a whole word
 * ("in 3 days"), which is `spaced`.
 */
export type TimeLabel = { lead?: string; value: string; unit?: string; spaced?: boolean; tail?: string };

/** The label as one string, for the dial's single-colour cell. */
export function labelText(label: TimeLabel): string {
	const core = label.unit ? `${label.value}${label.spaced ? " " : ""}${label.unit}` : label.value;
	return [label.lead, core, label.tail].filter(Boolean).join(" ");
}

/** Seconds are shown only from this close to a start. */
export const SECONDS_MS = 30_000;

/** "1:05": whole minutes as hours and minutes. */
function hoursMinutes(mins: number): string {
	return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
}

/**
 * Time until a start: "in 30sec" in the last half minute, "in 25min" within
 * the hour, "in 2:15h" later that day, "tomorrow", "in 3 days". Minutes
 * round up, so a label never says less time than is left ("in 0min").
 */
export function untilLabel(msUntil: number, dayOffset: number): TimeLabel {
	if (msUntil <= SECONDS_MS) return { lead: "in", value: String(Math.max(0, Math.ceil(msUntil / 1000))), unit: "sec" };
	const mins = Math.ceil(msUntil / 60_000);
	if (mins < 60) return { lead: "in", value: String(mins), unit: "min" };
	if (dayOffset === 1) return { value: "tomorrow" };
	if (dayOffset >= 2) return { lead: "in", value: String(dayOffset), unit: "days", spaced: true };
	return { lead: "in", value: hoursMinutes(mins), unit: "h" };
}

/** Time left in a running event: "12min left", "1:05h left"; never "0min". */
export function leftLabel(msLeft: number): TimeLabel {
	const mins = Math.max(1, Math.ceil(msLeft / 60_000));
	return mins < 60 ? { value: String(mins), unit: "min", tail: "left" } : { value: hoursMinutes(mins), unit: "h", tail: "left" };
}

/** Countdown text for the dial: "NOW" while running, otherwise untilLabel. */
export function formatCountdown(msUntil: number, running: boolean, dayOffset: number): string {
	return running ? "NOW" : labelText(untilLabel(msUntil, dayOffset));
}

/**
 * How long until an until/left label can next change: the next whole second
 * in the last half minute, otherwise the next whole minute (labels round up,
 * so they change as a minute boundary is crossed); never, for another day.
 */
export function labelChangeMs(msUntil: number, running: boolean, msLeft: number, dayOffset = 0): number {
	if (running) return msLeft % 60_000 || 60_000;
	if (msUntil <= 0) return 1_000;
	if (msUntil <= SECONDS_MS) return msUntil % 1_000 || 1_000;
	// "tomorrow" and "in 3 days" change at midnight, which the store re-reads anyway.
	if (dayOffset >= 1 && msUntil >= 60 * 60_000) return Number.POSITIVE_INFINITY;
	return Math.min(msUntil % 60_000 || 60_000, msUntil - SECONDS_MS);
}

/**
 * How full the ring and bar are, in percent. Before a start they sweep like a
 * minute hand over the last hour: empty at an hour out, a quarter at 45 min,
 * half at 30, full at the start. The band colours change only the colour,
 * never the position or the rate. While running, elapsed share of the event.
 */
export function urgencyFill(msUntil: number, running: boolean, startMs: number, endMs: number, now: number): number {
	if (running) {
		const span = Math.max(1, endMs - startMs);
		return Math.max(0, Math.min(100, (100 * (now - startMs)) / span));
	}
	return Math.max(0, Math.min(100, 100 * (1 - Math.max(0, msUntil) / SWEEP_MS)));
}
