import { occurrenceKey, type MergedEvent } from "./calendar/store.js";

/**
 * Only announce an event whose start was actually witnessed. Without this,
 * every plugin restart during an event would replay its sound.
 */
const ANNOUNCE_WINDOW_MS = 60_000;

/**
 * Starts this close together get one chime: two events at 10:00, or the
 * same start seen by a dial and a key, would otherwise play over each other.
 */
const CHIME_GAP_MS = 5_000;

/**
 * Chimes for every event start, once, however many dials and keys show it.
 * Shared by the dial action and the key controller, so a dial and a key that
 * see the same event do not both play the sound.
 */
export class Announcer {
	#announced = new Set<string>();
	readonly #startedAt: number;
	#lastChimeAt = -Infinity;

	constructor(startedAt = Date.now()) {
		this.#startedAt = startedAt;
	}

	/** True exactly once for an event, during the minute after its start. */
	shouldAnnounce(ev: Pick<MergedEvent, "id" | "start">, now = Date.now()): boolean {
		const startMs = ev.start * 1000;
		const since = now - startMs;
		if (since < 0 || since > ANNOUNCE_WINDOW_MS) return false;
		if (startMs < this.#startedAt) return false;
		const key = occurrenceKey(ev);
		if (this.#announced.has(key)) return false;
		this.#announced.add(key);
		if (this.#announced.size > 64) {
			this.#announced = new Set([...this.#announced].slice(-32));
		}
		return true;
	}

	/**
	 * Whether to play the sound now: true when any of these events has just
	 * started and nothing chimed in the last few seconds. Every event that has
	 * started is marked either way, so it never chimes later.
	 */
	chime(events: readonly Pick<MergedEvent, "id" | "start">[], now = Date.now()): boolean {
		let due = false;
		for (const ev of events) if (this.shouldAnnounce(ev, now)) due = true;
		if (!due || now - this.#lastChimeAt < CHIME_GAP_MS) return false;
		this.#lastChimeAt = now;
		return true;
	}
}
