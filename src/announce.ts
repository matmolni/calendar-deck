import type { MergedEvent } from "./calendar/store.js";

/**
 * Only announce an event whose start was actually witnessed. Without this,
 * every plugin restart during a meeting would replay its sound.
 */
const ANNOUNCE_WINDOW_MS = 60_000;

/**
 * Chimes once per event start, however many dials and keys show it. Shared by
 * the dial action and the key controller, so a dial and a key counting down to
 * the same meeting do not both play the sound.
 */
export class Announcer {
	#announced = new Set<string>();
	readonly #startedAt: number;

	constructor(startedAt = Date.now()) {
		this.#startedAt = startedAt;
	}

	/** True exactly once for an event, during the minute after its start. */
	shouldAnnounce(ev: Pick<MergedEvent, "id" | "start">, now = Date.now()): boolean {
		const startMs = ev.start * 1000;
		const since = now - startMs;
		if (since < 0 || since > ANNOUNCE_WINDOW_MS) return false;
		if (startMs < this.#startedAt) return false;
		if (this.#announced.has(ev.id)) return false;
		this.#announced.add(ev.id);
		if (this.#announced.size > 64) {
			this.#announced = new Set([...this.#announced].slice(-32));
		}
		return true;
	}
}
