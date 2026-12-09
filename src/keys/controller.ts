import type { JsonObject } from "@elgato/utils";

import type { Announcer } from "../announce.js";
import {
	type AuthStatus,
	type CalendarInfo,
	type CalendarState,
	type Config,
	defaultCalendarIds,
	type MergedEvent,
	readConfig,
	type RefreshReason,
	shapeEvents,
} from "../calendar/store.js";
import { type MeetingLink, openMeetingLink, pickMeetingLink, WEB_HOLD_MS } from "../links.js";
import { type KeyFlash, type KeyView, keyTile } from "../render/key.js";
import { BAND_EDGES_MS, BLINK_HALF_MS, FINAL_MS, labelChangeMs } from "../render/timing.js";
import { PRIVACY_PANE, type System } from "../system.js";
import { assignSlots, groupKey } from "./sequence.js";

/**
 * The controller for Next Event keys (the template's controller pattern):
 * the action only forwards events; this owns every key's settings, its place
 * in a row of keys, its gestures and its image.
 *
 * Gestures: a hold joins, a tap opens the calendar app (or what the key's
 * tapAction setting names). The hold fires the moment LONG_PRESS_MS passes while the key is still down,
 * as Stream Deck's own actions do; the key-up after it is ignored, a key-up
 * before it is a tap, and a key-up without a key-down (after a profile
 * switch) does nothing. A hold that opened the meeting's app and is kept
 * down until WEB_HOLD_MS opens it in the browser as well, for when the app
 * link does not land on the meeting.
 */

/** A key fires its hold once held this long. */
export const LONG_PRESS_MS = 500;
const FLASH_MS = 1_500;
/** Re-read the calendar before joining when the last read is older than this. */
const JOIN_FRESHNESS_MS = 30_000;

/** The parts of a Stream Deck key the controller drives; tests pass fakes. */
export type KeyHandle = {
	readonly coordinates?: Readonly<{ column: number; row: number }>;
	readonly deviceId: string;
	setImage(image: string): Promise<void>;
	setSettings(settings: JsonObject): Promise<void>;
};

/** What the controller needs from CalendarStore; tests pass a fake. */
export type StoreLike = {
	getState(): Readonly<CalendarState>;
	now(): number;
	onChange(cb: () => void): { dispose(): void };
	setSelection(instanceId: string, calendarIds: string[]): void;
	dropSelection(instanceId: string): void;
	setVisible(visible: boolean, viewer?: string): void;
	refresh(reason: RefreshReason): Promise<void>;
	requestAccess(): Promise<AuthStatus>;
	listCalendars(): Promise<CalendarInfo[]>;
};

export type KeyLog = { error(message: string): void; info(message: string): void };

export type KeyControllerOptions = {
	store: StoreLike;
	system: System;
	announcer: Announcer;
	/** streamDeck.system.openUrl: the host opens web join links. */
	openUrl(url: string): Promise<void>;
	log: KeyLog;
	/** Run the repaint timer; tests call render() instead. */
	tick?: boolean;
};

type Instance = { handle: KeyHandle; cfg: Config };

/** A meeting a hold opened, and where. */
export type Joined = { link: MeetingLink; via: "app" | "web" };

/**
 * Settings a change to one key passes on to the rest of its row, so editing a
 * filter or the sound never quietly splits the row. Calendars are not among
 * them: the calendar window asks whether to change the row (applyCalendarsToRow).
 */
const ROW_SETTINGS = [
	"dedupe",
	"hideFree",
	"showRunning",
	"sound",
	"soundName",
	"roomBaseUrl",
	"extraHosts",
	"blink",
	"tapAction",
	"tapApp",
	"tapUrl",
] as const;

const VIEWER = "keys";

export class KeyController {
	readonly #opts: KeyControllerOptions;
	readonly #instances = new Map<string, Instance>();
	/** Hold timers for keys that are down. */
	readonly #downs = new Map<string, NodeJS.Timeout>();
	/** Browser timers for keys that are down; cleared by the key-up. */
	readonly #webHolds = new Map<string, NodeJS.Timeout>();
	/** The join a key's current press started, for its browser timer. */
	readonly #joins = new Map<string, Promise<Joined | null>>();
	readonly #flashes = new Map<string, { flash: KeyFlash; until: number }>();
	readonly #rendered = new Map<string, string>();
	#tick?: NodeJS.Timeout;

	constructor(opts: KeyControllerOptions) {
		this.#opts = opts;
		opts.store.onChange(() => this.render());
	}

	add(id: string, handle: KeyHandle, settings: JsonObject = {}): void {
		let cfg = readConfig(settings as Partial<Config>);
		// A key just placed beside others joins them: it takes the settings of the
		// nearest key on the page, so it continues their row instead of starting one.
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
		clearTimeout(this.#webHolds.get(id));
		this.#webHolds.delete(id);
		this.#joins.delete(id);
		this.#flashes.delete(id);
		this.#rendered.delete(id);
		if (!this.#instances.delete(id)) return;
		this.#opts.store.dropSelection(id);
		if (this.#instances.size === 0) {
			clearTimeout(this.#tick);
			this.#tick = undefined;
			this.#opts.store.setVisible(false, VIEWER);
			return;
		}
		// The keys after this one move up a place.
		this.render();
	}

	/**
	 * A key's settings changed in its inspector. Filter, link and sound changes
	 * go to every key of the row it was in, so the row stays one row.
	 */
	updateSettings(id: string, settings: JsonObject): void {
		const inst = this.#instances.get(id);
		if (!inst) return;
		const next = readConfig(settings as Partial<Config>);
		const row = this.#rowOf(id).filter((key) => key !== id);
		const changed = ROW_SETTINGS.filter((field) => JSON.stringify(inst.cfg[field]) !== JSON.stringify(next[field]));
		inst.cfg = next;
		this.#opts.store.setSelection(id, next.calendarIds);
		if (changed.length > 0) {
			const patch = Object.fromEntries(changed.map((field) => [field, structuredClone(next[field])]));
			for (const key of row) {
				const other = this.#instances.get(key)!;
				other.cfg = { ...other.cfg, ...patch };
				other.handle.setSettings(other.cfg).catch((err) => this.#opts.log.error(`save settings for ${key} failed: ${err}`));
			}
		}
		this.render();
	}

	/** Every key can be held, so key-down only starts the hold timers. */
	keyDown(id: string): void {
		if (!this.#instances.has(id)) return;
		clearTimeout(this.#downs.get(id));
		clearTimeout(this.#webHolds.get(id));
		this.#joins.delete(id);
		this.#downs.set(
			id,
			setTimeout(() => {
				this.#downs.delete(id);
				if (this.#instances.has(id)) this.#joins.set(id, this.hold(id));
			}, LONG_PRESS_MS),
		);
		this.#webHolds.set(
			id,
			setTimeout(() => {
				this.#webHolds.delete(id);
				// The join may still be re-reading the calendar: wait for it.
				void this.#joins.get(id)?.then((joined) => {
					if (joined?.via === "app" && this.#instances.has(id)) void this.#openInBrowser(id, joined.link);
				});
			}, WEB_HOLD_MS),
		);
	}

	/** A key-up before the hold fired is a tap; any other key-up does nothing. */
	keyUp(id: string): void {
		clearTimeout(this.#webHolds.get(id));
		this.#webHolds.delete(id);
		const timer = this.#downs.get(id);
		if (timer === undefined) return;
		clearTimeout(timer);
		this.#downs.delete(id);
		this.tap(id);
	}

	/**
	 * Open what the key's tapAction names: the default calendar app unless set
	 * otherwise. An app or link left blank falls back to the calendar app.
	 */
	tap(id: string): void {
		const inst = this.#instances.get(id);
		if (!inst) return;
		const { system, log } = this.#opts;
		const { tapAction, tapApp, tapUrl } = inst.cfg;
		const app = tapApp.trim();
		const url = tapLink(tapUrl);
		const failed = () => this.#flash(id, { text: "NO APP", ok: false });
		if (tapAction === "none") return;
		this.#flash(id, { text: "OPENING", ok: true });
		if (tapAction === "app" && app) {
			log.info(`tap: opening ${app}`);
			void system.launchApp(app).then((ok) => ok || failed());
		} else if (tapAction === "url" && url) {
			log.info(`tap: opening ${url}`);
			// Web links through Stream Deck; app links through macOS, which knows their apps.
			if (/^https?:/i.test(url)) {
				void this.#opts.openUrl(url).catch((err) => log.error(`open ${url} failed: ${err}`));
			} else {
				void system.openApp(url).then((ok) => ok || failed());
			}
		} else {
			log.info("tap: opening the calendar app");
			system.openCalendar();
		}
	}

	/**
	 * Join the online meeting of the event this key shows, in its app when there is one.
	 * Without access, the hold asks for it (or opens Privacy settings once denied); with
	 * nothing to join, it says so. Resolves to the join, if one was opened.
	 */
	async hold(id: string): Promise<Joined | null> {
		const inst = this.#instances.get(id);
		if (!inst) return null;
		const { store, system, log } = this.#opts;
		const state = store.getState();

		switch (state.kind) {
			case "needs-consent": {
				const status = await store.requestAccess();
				if (status === 3) for (const key of this.#instances.keys()) await this.ensureDefaultSelection(key);
				return null;
			}
			case "denied":
				system.open(PRIVACY_PANE);
				this.#flash(id, { text: "SETTINGS", ok: true });
				return null;
			case "booting":
			case "requesting":
				return null;
		}

		const shown = this.#eventFor(id);
		if (!shown) {
			if (state.kind === "error") {
				this.#flash(id, { text: "RETRYING", ok: false });
				await store.refresh("press");
			} else {
				this.#flash(id, { text: "NOTHING", ok: false });
			}
			return null;
		}

		// Staleness only does harm here: opening a cancelled meeting's room. Fail
		// open if the re-read errors — a cached link beats nothing.
		if (Date.now() - state.lastProbeAt > JOIN_FRESHNESS_MS) {
			try {
				await store.refresh("press");
			} catch {
				/* the cached event below */
			}
		}
		const target = this.#visibleEvents(inst).find((e) => e.id === shown.id) ?? this.#eventFor(id);
		if (!target) {
			this.#flash(id, { text: "CANCELLED", ok: false });
			return null;
		}

		const link = pickMeetingLink(target, inst.cfg);
		if (link) {
			this.#flash(id, { text: "JOINING", ok: true });
			const via = await openMeetingLink(link, { web: this.#opts.openUrl, app: system.openApp }).catch((err) => {
				log.error(`open ${link.url} failed: ${err}`);
				return null;
			});
			if (!via) return null;
			log.info(`joining "${target.title}" (${link.kind} link, in the ${via === "app" ? "app" : "browser"})`);
			return { link, via };
		}
		log.info(`no meeting link for "${target.title}" — opening Calendar`);
		this.#flash(id, { text: "NO LINK", ok: false });
		system.openCalendar();
		return null;
	}

	/** The long hold: the meeting went to its app, the person wants the browser. */
	async #openInBrowser(id: string, link: MeetingLink): Promise<void> {
		this.#opts.log.info(`held on: opening ${link.url} in the browser`);
		this.#flash(id, { text: "BROWSER", ok: true });
		await this.#opts.openUrl(link.url).catch((err) => this.#opts.log.error(`open ${link.url} failed: ${err}`));
	}

	/**
	 * First placement: pick the person's own calendars rather than "all",
	 * which on a machine with delegated calendars shows colleagues' events.
	 */
	async ensureDefaultSelection(id: string): Promise<void> {
		const inst = this.#instances.get(id);
		if (!inst || inst.cfg.configured) return;
		const calendars = await this.#opts.store.listCalendars();
		if (calendars.length === 0 || !this.#instances.has(id)) return;
		inst.cfg = { ...inst.cfg, configured: true, calendarIds: defaultCalendarIds(calendars) };
		await inst.handle.setSettings(inst.cfg).catch((err) => this.#opts.log.error(`save settings failed: ${err}`));
		this.#opts.store.setSelection(id, inst.cfg.calendarIds);
		this.render();
	}

	/** The keys in this key's row: same device, same calendars and filters. */
	#rowOf(id: string): string[] {
		const inst = this.#instances.get(id);
		if (!inst) return [];
		const group = groupKey(inst.cfg);
		return [...this.#instances]
			.filter(([, other]) => other.handle.deviceId === inst.handle.deviceId && groupKey(other.cfg) === group)
			.map(([key]) => key);
	}

	/** How many keys share this key's row, for the calendar picker's "apply to the row". */
	rowSize(id: string): number {
		return this.#rowOf(id).length;
	}

	/** Every Next Event key on this key's page, this one included: same device, and only visible keys exist. */
	#pageOf(id: string): string[] {
		const inst = this.#instances.get(id);
		if (!inst) return [];
		return [...this.#instances].filter(([, other]) => other.handle.deviceId === inst.handle.deviceId).map(([key]) => key);
	}

	/** For the inspector: this key's place in its row, and how many keys the page has. */
	placement(id: string): { rowSize: number; position: number; pageSize: number } {
		return {
			rowSize: this.#rowOf(id).length,
			position: (this.#slots().get(id) ?? 0) + 1,
			pageSize: this.#pageOf(id).length,
		};
	}

	/**
	 * Gives every other key on this key's page all of this key's settings, so
	 * they form one row. Returns how many keys changed.
	 */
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

	/** The configured key closest to where this one was placed, on the same device. */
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

	/**
	 * Gives every key in this key's row the same calendars. A row is defined by
	 * its keys seeing the same events, so changing one key alone would split it
	 * off and its neighbours would show the same events again. Each key's
	 * settings are saved with it, as if edited in its own inspector.
	 */
	applyCalendarsToRow(id: string, calendarIds: string[]): void {
		const ids = calendarIds.filter((c) => typeof c === "string");
		for (const key of this.#rowOf(id)) {
			const inst = this.#instances.get(key)!;
			inst.cfg = { ...inst.cfg, configured: true, calendarIds: [...ids] };
			inst.handle.setSettings(inst.cfg).catch((err) => this.#opts.log.error(`save settings for ${key} failed: ${err}`));
			this.#opts.store.setSelection(key, inst.cfg.calendarIds);
		}
		this.render();
	}

	/** What each key shows; exposed for the `dump` deep link and tests. */
	describe(): { id: string; slot: number; view: KeyView }[] {
		const slots = this.#slots();
		return [...this.#instances.keys()].map((id) => ({ id, slot: slots.get(id) ?? 0, view: this.#view(id, slots) }));
	}

	/** Repaints every key whose image changed, chimes for a start, and re-arms the timer. */
	render(): void {
		this.#announce();
		const slots = this.#slots();
		const now = Date.now();
		for (const [id, inst] of this.#instances) {
			const flash = this.#flashes.get(id);
			const active = flash && flash.until > now ? flash.flash : undefined;
			if (flash && !active) this.#flashes.delete(id);
			this.#setImage(id, inst, keyTile(this.#view(id, slots), active));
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
				group: groupKey(inst.cfg),
			})),
		);
	}

	#visibleEvents(inst: Instance): MergedEvent[] {
		const { store } = this.#opts;
		return shapeEvents(store.getState().events, inst.cfg, store.now());
	}

	#eventFor(id: string, slots = this.#slots()): MergedEvent | undefined {
		const inst = this.#instances.get(id);
		return inst ? this.#visibleEvents(inst)[slots.get(id) ?? 0] : undefined;
	}

	#view(id: string, slots: Map<string, number>): KeyView {
		const inst = this.#instances.get(id)!;
		const state = this.#opts.store.getState();
		const slot = slots.get(id) ?? 0;
		const first = slot === 0;

		// Without calendar data, the first key explains why; the rest stay quiet.
		switch (state.kind) {
			case "booting":
			case "needs-consent":
			case "requesting":
			case "denied":
			case "no-calendars":
			case "misconfigured":
				return first ? { kind: state.kind } : { kind: "no-more" };
			case "error":
				if (state.events.length === 0) return first ? { kind: "error" } : { kind: "no-more" };
				break;
		}

		const events = this.#visibleEvents(inst);
		const ev = events[slot];
		if (!ev) return first ? { kind: "empty", widened: state.widened } : { kind: "no-more" };
		const now = this.#opts.store.now();
		// The row's last key owns up to events running now that no key has room for.
		const rowLength = this.#rowOf(id).length;
		const more =
			slot === rowLength - 1
				? events.slice(rowLength).filter((e) => e.start * 1000 <= now && now < e.end * 1000).length
				: 0;
		return {
			kind: "event",
			event: ev,
			now,
			todayStart: state.todayStart,
			tz: state.tz,
			stale: state.stale,
			hasLink: pickMeetingLink(ev, inst.cfg) !== null,
			...(more > 0 ? { more } : {}),
			...(inst.cfg.blink ? { blink: true } : {}),
		};
	}

	/**
	 * A chime for every start among a key's events, whether or not a key shows
	 * that event (an overlapping event on a single key still chimes), shared
	 * with the dial; only for keys that have sound on. Running events are
	 * looked at even when the key hides them, since hiding happens at the start.
	 */
	#announce(): void {
		const { announcer, store, system } = this.#opts;
		const now = store.now();
		const { events } = store.getState();
		for (const inst of this.#instances.values()) {
			if (!inst.cfg.sound) continue;
			const candidates = shapeEvents(events, { ...inst.cfg, showRunning: true }, now);
			if (announcer.chime(candidates, now)) system.play(inst.cfg.soundName);
		}
	}

	#flash(id: string, flash: KeyFlash): void {
		this.#flashes.set(id, { flash, until: Date.now() + FLASH_MS });
		this.render();
		setTimeout(() => this.render(), FLASH_MS + 50).unref?.();
	}

	/** Sends an image only when it changed; a failed send is retried on the next render. */
	#setImage(id: string, inst: Instance, image: string): void {
		if (this.#rendered.get(id) === image) return;
		this.#rendered.set(id, image);
		inst.handle.setImage(image).catch(() => this.#rendered.delete(id));
	}

	/**
	 * Wakes as often as the fastest-changing key needs: every half beat for a
	 * key flashing in its last seconds, every second within ten minutes or
	 * while running (the ring moves), every 15 s within the hour, every minute
	 * otherwise, and on the moment a shown event changes band or its time
	 * label changes. Unchanged images are not sent, so ticks are cheap.
	 */
	#schedule(): void {
		clearTimeout(this.#tick);
		this.#tick = undefined;
		if (this.#opts.tick === false || this.#instances.size === 0) return;
		const now = this.#opts.store.now();
		const slots = this.#slots();
		let delay = 60_000;
		for (const [id, inst] of this.#instances) {
			const ev = this.#eventFor(id, slots);
			if (!ev) continue;
			const msUntil = ev.start * 1000 - now;
			const running = msUntil <= 0 && now < ev.end * 1000;
			delay = Math.min(delay, running || msUntil <= 10 * 60_000 ? 1_000 : msUntil <= 60 * 60_000 ? 15_000 : 60_000);
			// On the moment "in 25min" becomes "in 24min", not up to a tick later.
			const dayOffset = Math.round((ev.dayStart - this.#opts.store.getState().todayStart) / 86_400);
			delay = Math.min(delay, labelChangeMs(msUntil, running, ev.end * 1000 - now, dayOffset) + 20);
			if (running) continue;
			if (inst.cfg.blink && msUntil > 0 && msUntil <= FINAL_MS) {
				delay = Math.min(delay, BLINK_HALF_MS - (now % BLINK_HALF_MS) + 5);
			}
			const edge = BAND_EDGES_MS.find((ms) => msUntil > ms);
			if (edge !== undefined) delay = Math.min(delay, msUntil - edge + 20);
		}
		// Wake on the next start of any event, shown or not, so its chime and a
		// "+N" are on time.
		for (const inst of this.#instances.values()) {
			for (const e of shapeEvents(this.#opts.store.getState().events, { ...inst.cfg, showRunning: true }, now)) {
				const until = e.start * 1000 - now;
				if (until > 0) {
					delay = Math.min(delay, until + 50);
					break;
				}
			}
		}
		this.#tick = setTimeout(() => this.render(), delay);
		this.#tick.unref?.();
	}
}

/** A link from settings, with https:// assumed when it has no scheme; "" when blank. */
export function tapLink(raw: string): string {
	const url = raw.trim();
	if (!url) return "";
	return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}
