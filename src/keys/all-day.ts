import type { JsonObject } from "@elgato/utils";

import { dayLabel, dayStartMs, eventsOnDay, shapeAllDay, spanAround } from "../calendar/days.js";
import { type AllDayEvent, type Config, initialSelection, needsSelection, readConfig, viewKind } from "../calendar/store.js";
import { type AllDayView, allDayTile } from "../render/all-day.js";
import type { KeyFlash } from "../render/key.js";
import { PRIVACY_PANE, type System } from "../system.js";
import { runTap } from "../tap.js";
import { type KeyHandle, type KeyLog, LONG_PRESS_MS, type StoreLike } from "./controller.js";
import { assignSlots } from "./sequence.js";

/**
 * The controller for All-Day keys: each shows one day's all-day events, one
 * at a time. Keys placed together count off days the way Next Event keys
 * count off events: on one device, keys with the same calendars and duplicate
 * setting form a row, in reading order; the first stands for today, the next
 * for tomorrow, and so on.
 *
 * Gestures: on a day with several events a tap shows the next one ("2/3"),
 * round to the first again; on a day with one or none a tap does nothing. A
 * hold opens what the key's tapAction names, on the event shown where it can
 * (the calendar app by default); without calendar access a hold asks for it,
 * as on Next Event keys.
 */

const FLASH_MS = 1_500;
const VIEWER = "all-day";

/** Settings a change to one key passes on to its row, so the row stays one row. */
const ROW_SETTINGS = ["dedupe", "tapAction", "tapApp", "tapUrl"] as const;

export type AllDayStoreLike = StoreLike & { setAllDayReach(viewer: string, days: number): void };

export type AllDayControllerOptions = {
	store: AllDayStoreLike;
	system: System;
	/** streamDeck.system.openUrl: the host opens web pages. */
	openUrl(url: string): Promise<void>;
	log: KeyLog;
	/** Run the midnight timer; tests call render() instead. */
	tick?: boolean;
};

type Instance = { handle: KeyHandle; cfg: Config };

/** The settings that decide which events a key sees, and so which keys form a row. */
export function allDayGroupKey(cfg: Pick<Config, "calendarIds" | "dedupe">): string {
	return JSON.stringify([[...cfg.calendarIds].sort(), cfg.dedupe]);
}

export class AllDayController {
	readonly #opts: AllDayControllerOptions;
	readonly #instances = new Map<string, Instance>();
	/** Hold timers for keys that are down. */
	readonly #downs = new Map<string, NodeJS.Timeout>();
	/** Which of its day's events a key shows, and for which day: a new day starts at the first. */
	readonly #cursors = new Map<string, { dayMs: number; index: number }>();
	readonly #flashes = new Map<string, { flash: KeyFlash; until: number }>();
	readonly #rendered = new Map<string, string>();
	#reach = 0;
	#tick?: NodeJS.Timeout;

	constructor(opts: AllDayControllerOptions) {
		this.#opts = opts;
		opts.store.onChange(() => this.render());
	}

	add(id: string, handle: KeyHandle, settings: JsonObject = {}): void {
		let cfg = readConfig(settings as Partial<Config>);
		// A key placed beside others continues their row: it takes the nearest one's settings.
		const model = cfg.configured ? undefined : this.#nearest(handle);
		if (model) {
			cfg = { ...model.cfg };
			handle.setSettings(cfg).catch((err) => this.#opts.log.error(`save settings failed: ${err}`));
		}
		this.#instances.set(id, { handle, cfg });
		this.#rendered.delete(id);
		const { store } = this.#opts;
		store.setSelection(id, cfg.calendarIds);
		store.setVisible(true, VIEWER);
		this.render();
		void store.refresh("appear");
		void this.ensureDefaultSelection(id);
	}

	remove(id: string): void {
		clearTimeout(this.#downs.get(id));
		this.#downs.delete(id);
		this.#cursors.delete(id);
		this.#flashes.delete(id);
		this.#rendered.delete(id);
		if (!this.#instances.delete(id)) return;
		this.#opts.store.dropSelection(id);
		if (this.#instances.size === 0) {
			clearTimeout(this.#tick);
			this.#tick = undefined;
			this.#reach = 0;
			this.#opts.store.setAllDayReach(VIEWER, 0);
			this.#opts.store.setVisible(false, VIEWER);
			return;
		}
		this.render();
	}

	updateSettings(id: string, settings: JsonObject): void {
		const inst = this.#instances.get(id);
		if (!inst) return;
		const next = readConfig(settings as Partial<Config>);
		const row = this.#rowOf(id).filter((key) => key !== id);
		const changed = ROW_SETTINGS.filter((field) => inst.cfg[field] !== next[field]);
		inst.cfg = next;
		this.#opts.store.setSelection(id, next.calendarIds);
		if (changed.length > 0) {
			const patch = Object.fromEntries(changed.map((field) => [field, next[field]]));
			for (const key of row) {
				const other = this.#instances.get(key)!;
				other.cfg = { ...other.cfg, ...patch };
				other.handle.setSettings(other.cfg).catch((err) => this.#opts.log.error(`save settings for ${key} failed: ${err}`));
			}
		}
		this.render();
	}

	keyDown(id: string): void {
		if (!this.#instances.has(id)) return;
		clearTimeout(this.#downs.get(id));
		this.#downs.set(
			id,
			setTimeout(() => {
				this.#downs.delete(id);
				if (this.#instances.has(id)) void this.hold(id);
			}, LONG_PRESS_MS),
		);
	}

	/** A key-up before the hold fired is a tap; any other key-up does nothing. */
	keyUp(id: string): void {
		const timer = this.#downs.get(id);
		if (timer === undefined) return;
		clearTimeout(timer);
		this.#downs.delete(id);
		this.tap(id);
	}

	/** The next of the day's events, if it has several; otherwise nothing. */
	tap(id: string): void {
		const day = this.#day(id);
		if (!day || day.events.length < 2) return;
		this.#cursors.set(id, { dayMs: day.dayMs, index: (day.index + 1) % day.events.length });
		this.#flashes.delete(id);
		this.render();
	}

	/** Open the calendar on the event shown, or ask for calendar access first. */
	async hold(id: string): Promise<void> {
		if (!this.#instances.has(id)) return;
		const { store, system } = this.#opts;
		switch (store.getState().kind) {
			case "needs-consent": {
				const status = await store.requestAccess();
				if (status === 3) for (const key of this.#instances.keys()) await this.ensureDefaultSelection(key);
				return;
			}
			case "denied":
				system.open(PRIVACY_PANE);
				this.#flash(id, { text: "SETTINGS", ok: true });
				return;
			case "booting":
			case "requesting":
				return;
		}
		this.#open(id);
	}

	#open(id: string): void {
		const inst = this.#instances.get(id)!;
		const day = this.#day(id);
		const shown = day?.events[day.index];
		const opening = runTap(inst.cfg, shown, this.#opts);
		if (!opening) return;
		this.#flash(id, { text: "OPENING", ok: true });
		void opening.then((ok) => ok || this.#flash(id, { text: "NO APP", ok: false }));
	}

	/**
	 * First placement: the person's own calendars, as for Next Event keys, but
	 * read-only ones too: Birthdays and holiday calendars are what these keys
	 * are for.
	 */
	async ensureDefaultSelection(id: string): Promise<void> {
		const inst = this.#instances.get(id);
		if (!inst || !needsSelection(inst.cfg)) return;
		const ids = initialSelection(inst.cfg, await this.#opts.store.listCalendars(), { readOnly: true });
		if (!ids || !this.#instances.has(id)) return;
		inst.cfg = { ...inst.cfg, configured: true, selectionVersion: 2, calendarIds: ids };
		await inst.handle.setSettings(inst.cfg).catch((err) => this.#opts.log.error(`save settings failed: ${err}`));
		this.#opts.store.setSelection(id, inst.cfg.calendarIds);
		this.render();
	}

	/** Gives every key in this key's row the same calendars, so the row stays one row. */
	applyCalendarsToRow(id: string, calendarIds: string[]): void {
		const ids = calendarIds.filter((c) => typeof c === "string");
		for (const key of this.#rowOf(id)) {
			const inst = this.#instances.get(key)!;
			inst.cfg = { ...inst.cfg, configured: true, selectionVersion: 2, calendarIds: [...ids] };
			inst.handle.setSettings(inst.cfg).catch((err) => this.#opts.log.error(`save settings for ${key} failed: ${err}`));
			this.#opts.store.setSelection(key, inst.cfg.calendarIds);
		}
		this.render();
	}

	/** Gives every other All-Day key on this key's page this key's settings, making one row. */
	syncPage(id: string): number {
		const source = this.#instances.get(id);
		if (!source) return 0;
		let changed = 0;
		for (const key of this.#pageOf(id)) {
			if (key === id) continue;
			const inst = this.#instances.get(key)!;
			inst.cfg = { ...source.cfg, calendarIds: [...source.cfg.calendarIds], extraHosts: [...source.cfg.extraHosts] };
			inst.handle.setSettings(inst.cfg).catch((err) => this.#opts.log.error(`save settings for ${key} failed: ${err}`));
			this.#opts.store.setSelection(key, inst.cfg.calendarIds);
			changed++;
		}
		this.render();
		return changed;
	}

	/** For the inspector: this key's place in its row, and how many All-Day keys the page has. */
	placement(id: string): { rowSize: number; position: number; pageSize: number } {
		return {
			rowSize: this.#rowOf(id).length,
			position: (this.#slots().get(id) ?? 0) + 1,
			pageSize: this.#pageOf(id).length,
		};
	}

	/** What each key shows; for the `dump` deep link and tests. */
	describe(): { id: string; slot: number; view: AllDayView }[] {
		const slots = this.#slots();
		return [...this.#instances.keys()].map((id) => ({ id, slot: slots.get(id) ?? 0, view: this.#view(id, slots) }));
	}

	/** Repaints every key whose image changed, and re-arms the midnight timer. */
	render(): void {
		const slots = this.#slots();
		this.#updateReach(slots);
		const now = Date.now();
		for (const [id, inst] of this.#instances) {
			const flash = this.#flashes.get(id);
			const active = flash && flash.until > now ? flash.flash : undefined;
			if (flash && !active) this.#flashes.delete(id);
			this.#setImage(id, inst, allDayTile(this.#view(id, slots), active));
		}
		this.#schedule();
	}

	// ---------------------------------------------------------------- internals

	#slots(): Map<string, number> {
		return assignSlots(
			[...this.#instances].map(([id, inst]) => ({
				id,
				deviceId: inst.handle.deviceId,
				row: inst.handle.coordinates?.row ?? 0,
				column: inst.handle.coordinates?.column ?? 0,
				group: allDayGroupKey(inst.cfg),
			})),
		);
	}

	/** The probe reads as many days as the longest row stands for. */
	#updateReach(slots: Map<string, number>): void {
		const reach = this.#instances.size === 0 ? 0 : Math.max(...slots.values()) + 1;
		if (reach === this.#reach) return;
		this.#reach = reach;
		this.#opts.store.setAllDayReach(VIEWER, reach);
	}

	#rowOf(id: string): string[] {
		const inst = this.#instances.get(id);
		if (!inst) return [];
		const group = allDayGroupKey(inst.cfg);
		return [...this.#instances]
			.filter(([, other]) => other.handle.deviceId === inst.handle.deviceId && allDayGroupKey(other.cfg) === group)
			.map(([key]) => key);
	}

	#pageOf(id: string): string[] {
		const inst = this.#instances.get(id);
		if (!inst) return [];
		return [...this.#instances].filter(([, other]) => other.handle.deviceId === inst.handle.deviceId).map(([key]) => key);
	}

	#nearest(handle: KeyHandle): Instance | undefined {
		const at = handle.coordinates ?? { column: 0, row: 0 };
		let best: Instance | undefined;
		let bestDistance = Infinity;
		for (const inst of this.#instances.values()) {
			if (inst.handle.deviceId !== handle.deviceId || !inst.cfg.configured) continue;
			const c = inst.handle.coordinates ?? { column: 0, row: 0 };
			const distance = Math.abs(c.column - at.column) + Math.abs(c.row - at.row);
			if (distance < bestDistance) {
				best = inst;
				bestDistance = distance;
			}
		}
		return best;
	}

	/** The day a key stands for, its events, and which of them it shows. */
	#day(id: string, slots = this.#slots()): { offset: number; dayMs: number; events: AllDayEvent[]; index: number } | undefined {
		const inst = this.#instances.get(id);
		if (!inst) return undefined;
		const offset = slots.get(id) ?? 0;
		const dayMs = dayStartMs(this.#opts.store.now(), offset);
		const events = eventsOnDay(shapeAllDay(this.#opts.store.getState().allDay, inst.cfg), dayMs);
		const cursor = this.#cursors.get(id);
		const index = cursor && cursor.dayMs === dayMs && events.length > 0 ? cursor.index % events.length : 0;
		return { offset, dayMs, events, index };
	}

	#view(id: string, slots: Map<string, number>): AllDayView {
		const state = this.#opts.store.getState();
		const day = this.#day(id, slots)!;
		const label = dayLabel(day.dayMs, day.offset);
		const today = day.offset === 0;

		// Without calendar data, the first key explains why; the rest only name their day.
		const kind = viewKind(state.kind, this.#instances.get(id)!.cfg);
		switch (kind) {
			case "booting":
			case "needs-consent":
			case "requesting":
			case "denied":
			case "no-calendars":
			case "misconfigured":
				return today ? { kind } : { kind: "waiting", label, today };
			case "error":
				if (state.lastProbeAt === 0) return today ? { kind: "error" } : { kind: "waiting", label, today };
				break;
		}

		const event = day.events[day.index];
		const span = event ? spanAround(event, day.dayMs) : { before: 0, after: 0 };
		return {
			kind: "day",
			label,
			today,
			date: new Date(day.dayMs).getDate(),
			index: day.index,
			count: day.events.length,
			stale: state.stale,
			...(event ? { event } : {}),
			...span,
		};
	}

	#flash(id: string, flash: KeyFlash): void {
		this.#flashes.set(id, { flash, until: Date.now() + FLASH_MS });
		this.render();
		setTimeout(() => this.render(), FLASH_MS + 50).unref?.();
	}

	#setImage(id: string, inst: Instance, image: string): void {
		if (this.#rendered.get(id) === image) return;
		this.#rendered.set(id, image);
		inst.handle.setImage(image).catch(() => this.#rendered.delete(id));
	}

	/**
	 * Nothing on these keys counts down: they change when the calendar does
	 * (the store says so) and at midnight, when every key moves on a day.
	 */
	#schedule(): void {
		clearTimeout(this.#tick);
		this.#tick = undefined;
		if (this.#opts.tick === false || this.#instances.size === 0) return;
		const now = this.#opts.store.now();
		this.#tick = setTimeout(() => this.render(), dayStartMs(now, 1) - now + 50);
		this.#tick.unref?.();
	}
}
