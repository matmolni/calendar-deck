import type { Config } from "../calendar/store.js";

/**
 * Keys placed together count off the calendar in reading order: on one
 * device, keys that see the same events (same calendars and filters) form a
 * row, ordered by row then column. The first shows the next or current event,
 * the second the one after it, and so on. Keys with other settings, or on
 * another device, start their own count — the same "dynamic tile" rule Herdr
 * Deck uses for its agent keys. Only visible keys exist, so a key on another
 * page or profile never takes a place.
 */

export type PlacedKey = {
	id: string;
	deviceId: string;
	row: number;
	column: number;
	/** Keys with the same group key see the same event list; see groupKey(). */
	group: string;
};

/** The settings that decide which events a key sees; display-only settings don't split a row. */
export function groupKey(cfg: Pick<Config, "calendarIds" | "dedupe" | "hideFree" | "showRunning">): string {
	return JSON.stringify([[...cfg.calendarIds].sort(), cfg.dedupe, cfg.hideFree, cfg.showRunning]);
}

/** Each key's place in its row of keys: 0 for the first. */
export function assignSlots(keys: readonly PlacedKey[]): Map<string, number> {
	const groups = new Map<string, PlacedKey[]>();
	for (const key of keys) {
		const g = `${key.deviceId}\u0000${key.group}`;
		const list = groups.get(g);
		if (list) list.push(key);
		else groups.set(g, [key]);
	}
	const slots = new Map<string, number>();
	for (const list of groups.values()) {
		list
			.sort((a, b) => a.row - b.row || a.column - b.column || a.id.localeCompare(b.id))
			.forEach((key, i) => slots.set(key.id, i));
	}
	return slots;
}
