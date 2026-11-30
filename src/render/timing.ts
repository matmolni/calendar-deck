/**
 * Time arithmetic shared by the dial strip and the keys: what the countdown
 * says, how urgent an event is, and how full the urgency gauge is. Pure, so
 * the two renderers can never disagree about when "soon" starts.
 */

export type Urgency = "calm" | "soon" | "near" | "imminent" | "running";

/** Fixed horizon for the urgency curve: a working-day scale. */
const HORIZON_MS = 4 * 3600 * 1000;

/** > 60 min calm, 15–60 soon, 2–15 near, 0–2 imminent; running once it has started. */
export function urgency(msUntil: number, running: boolean): Urgency {
	if (running) return "running";
	const mins = msUntil / 60_000;
	if (mins <= 2) return "imminent";
	if (mins <= 15) return "near";
	if (mins <= 60) return "soon";
	return "calm";
}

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
 * Countdown text. The left cell is ~110px at 24px, so roughly seven glyphs —
 * every branch below fits that.
 */
export function formatCountdown(msUntil: number, running: boolean, dayOffset: number): string {
	if (running) return "NOW";
	const mins = msUntil / 60_000;
	if (mins <= 10) {
		const total = Math.max(0, Math.round(msUntil / 1000));
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
	}
	if (mins < 60) return `${Math.round(mins)} min`;
	const hours = msUntil / 3_600_000;
	if (dayOffset === 1) return "tomorrow";
	if (dayOffset >= 2) return `in ${dayOffset} d`;
	let h = Math.floor(hours);
	let m = Math.round((hours - h) * 60);
	if (m === 60) {
		h += 1;
		m = 0;
	}
	return `${h}h ${m}m`;
}

/**
 * Urgency, not elapsed time. A literal now→start bar has no honest full scale,
 * and switching range by magnitude makes the fill jump at every boundary. This
 * curve is continuous and monotone: half full at an hour, three quarters at a
 * quarter of an hour, and never below a visible nub.
 */
export function urgencyFill(msUntil: number, running: boolean, startMs: number, endMs: number, now: number): number {
	if (running) {
		const span = Math.max(1, endMs - startMs);
		return Math.max(0, Math.min(100, (100 * (now - startMs)) / span));
	}
	return Math.max(3, 100 * (1 - Math.sqrt(Math.min(1, Math.max(0, msUntil) / HORIZON_MS))));
}
