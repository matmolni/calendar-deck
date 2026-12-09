import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { Logger } from "@elgato/utils/logging";

/**
 * Your answer to an invitation: "pending" is not answered yet, "none" means
 * the event is not an invitation to you (your own, or you organise it).
 */
export type Rsvp = "accepted" | "declined" | "tentative" | "pending" | "none";

/** Raw event as emitted by scripts/calendar.js. All times are epoch SECONDS. */
export type RawEvent = {
	id: string;
	title: string;
	start: number;
	end: number;
	dayStart: number;
	availability: 0 | 1 | 2 | 3;
	status: 0 | 1 | 2;
	calId: string;
	calName: string;
	location: string;
	urls: string[];
	/** Missing from probes older than the field, and from fixtures: treated as "none". */
	rsvp?: Rsvp;
	/** One occurrence of a repeating event. Missing from older probes and fixtures. */
	recurring?: boolean;
};

/**
 * An all-day event, as the probe reports it in its own list (`allDay`), apart
 * from the timed events: nothing that counts down ever sees one. `start` is
 * the local midnight it begins on; `end` is on or before the local midnight
 * after its last day (EventKit gives 23:59:59 of that day, or the midnight).
 */
export type AllDayEvent = Pick<RawEvent, "id" | "title" | "start" | "end" | "availability" | "calId" | "calName" | "rsvp" | "recurring">;

/**
 * The calendar id of the deep-link harness's sample events. They show on every
 * key and dial whatever calendars it has chosen, so the samples can be tried
 * on a real deck; a real EventKit id is a UUID and never this.
 */
export const SAMPLE_CALENDAR = "fixture";

/** An invitation you said maybe to, or have not answered: shown, but marked. */
export function isUnsure(ev: Pick<RawEvent, "rsvp">): boolean {
	return ev.rsvp === "tentative" || ev.rsvp === "pending";
}

/**
 * One occurrence of an event. EventKit gives every occurrence of a repeating
 * series the same `eventIdentifier` (only one changed on its own gets a
 * `/RID=` suffix), so the id alone cannot tell Monday's stand-up from
 * Tuesday's: anything that remembers "this event" keys on this instead.
 */
export function occurrenceKey(e: Pick<RawEvent, "id" | "start">): string {
	return `${e.id}|${e.start}`;
}

/**
 * The part of a title that decides whether two events are the same one:
 * letters and digits of any script, case and width folded. "Sprint Review"
 * and "SprintReview" match; "Планёрка" and "Ретро" stay apart.
 */
export function titleKey(title: string): string {
	return title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** An event after duplicate collapsing; `mergedCount` is 1 when nothing merged. */
export type MergedEvent = RawEvent & { mergedCount: number };

export type CalendarInfo = {
	id: string;
	name: string;
	source: string;
	writable: boolean;
};

/** EKAuthorizationStatus: 0 notDetermined, 1 restricted, 2 denied, 3 fullAccess, 4 writeOnly. */
export type AuthStatus = 0 | 1 | 2 | 3 | 4;

export type StateKind =
	| "booting"
	| "needs-consent"
	| "requesting"
	| "denied"
	| "ready"
	| "empty"
	| "no-calendars"
	| "error"
	| "misconfigured";

export type CalendarState = {
	kind: StateKind;
	events: MergedEvent[];
	/** All-day events from today on, for as many days as All-Day keys asked for; sorted by start. */
	allDay: AllDayEvent[];
	/** Local midnight of the probe's "today", epoch seconds. */
	todayStart: number;
	/** The next local midnight, epoch seconds: 23 or 25 hours on across a clock change. */
	tomorrowStart?: number;
	tz: string;
	/** True when the last probe failed but we are still serving a warm cache. */
	stale: boolean;
	widened: boolean;
	lastProbeAt: number;
	error?: string;
};

export type Config = {
	/** False until the first run has picked a default selection. */
	configured: boolean;
	/** The calendars shown; none ticked shows nothing. */
	calendarIds: string[];
	/**
	 * 2 from 1.0 on. Before, an empty `calendarIds` meant every calendar;
	 * `initialSelection()` turns such a selection into the full list once.
	 */
	selectionVersion: number;
	dedupe: boolean;
	hideFree: boolean;
	roomBaseUrl: string;
	extraHosts: string[];
	/** Play a system sound when an event starts. */
	sound: boolean;
	/** A name from /System/Library/Sounds, without the extension. */
	soundName: string;
	/** Seconds the display stays on a browsed event; 0 never returns on its own. */
	autoReturnSec: number;
	/** Keep an event that is happening right now at the top of the list. */
	showRunning: boolean;
	/** Flash red in the last seconds before an event starts. */
	blink: boolean;
	/** What tapping a key opens: the default calendar app, another app, a link, or nothing. */
	tapAction: TapAction;
	/** The app a tap opens with tapAction "app": a name such as "Fantastical", or a path. */
	tapApp: string;
	/** The link a tap opens with tapAction "url". */
	tapUrl: string;
};

export const TAP_ACTIONS = ["calendar", "app", "url", "none"] as const;
export type TapAction = (typeof TAP_ACTIONS)[number];

export const DEFAULT_CONFIG: Config = {
	configured: false,
	calendarIds: [],
	selectionVersion: 2,
	dedupe: true,
	hideFree: true,
	roomBaseUrl: "",
	extraHosts: [],
	sound: true,
	soundName: "Ping",
	autoReturnSec: 20,
	showRunning: true,
	blink: true,
	tapAction: "calendar",
	tapApp: "",
	tapUrl: "",
};

/** Fills in defaults for anything a dial or key has not been configured with yet. */
export function readConfig(raw: Partial<Config> | undefined): Config {
	return {
		configured: raw?.configured === true,
		calendarIds: Array.isArray(raw?.calendarIds) ? raw.calendarIds : DEFAULT_CONFIG.calendarIds,
		selectionVersion:
			typeof raw?.selectionVersion === "number" ? raw.selectionVersion : raw?.configured === true ? 1 : 2,
		dedupe: typeof raw?.dedupe === "boolean" ? raw.dedupe : DEFAULT_CONFIG.dedupe,
		hideFree: typeof raw?.hideFree === "boolean" ? raw.hideFree : DEFAULT_CONFIG.hideFree,
		roomBaseUrl: typeof raw?.roomBaseUrl === "string" ? raw.roomBaseUrl : DEFAULT_CONFIG.roomBaseUrl,
		extraHosts: Array.isArray(raw?.extraHosts) ? raw.extraHosts : DEFAULT_CONFIG.extraHosts,
		sound: typeof raw?.sound === "boolean" ? raw.sound : DEFAULT_CONFIG.sound,
		soundName: typeof raw?.soundName === "string" && raw.soundName ? raw.soundName : DEFAULT_CONFIG.soundName,
		autoReturnSec:
			typeof raw?.autoReturnSec === "number" && raw.autoReturnSec >= 0
				? raw.autoReturnSec
				: DEFAULT_CONFIG.autoReturnSec,
		showRunning: typeof raw?.showRunning === "boolean" ? raw.showRunning : DEFAULT_CONFIG.showRunning,
		blink: typeof raw?.blink === "boolean" ? raw.blink : DEFAULT_CONFIG.blink,
		tapAction: TAP_ACTIONS.includes(raw?.tapAction as TapAction) ? raw!.tapAction! : DEFAULT_CONFIG.tapAction,
		tapApp: typeof raw?.tapApp === "string" ? raw.tapApp : DEFAULT_CONFIG.tapApp,
		tapUrl: typeof raw?.tapUrl === "string" ? raw.tapUrl : DEFAULT_CONFIG.tapUrl,
	};
}

export type RefreshReason =
	| "start"
	| "appear"
	| "cadence"
	| "wake"
	| "midnight"
	| "boundary"
	| "press"
	| "settings"
	| "drift";

const OSASCRIPT = "/usr/bin/osascript";

const TIMEOUT_STATUS = 5_000;
const TIMEOUT_QUERY = 10_000;
/** Never kill the request child on a short timer — the TCC prompt belongs to tccd. */
const TIMEOUT_REQUEST = 300_000;

/** How long to wait for the user to answer the prompt, and how often to look. */
const REQUEST_BUDGET_MS = 180_000;
const REQUEST_POLL_MS = 1_500;

const CADENCE_IDLE = 120_000;
const CADENCE_NEAR = 30_000;
const CADENCE_EMPTY = 600_000;
/**
 * Probe burst after the first read (the first key appearing), because CalDAV
 * accounts may not have synced yet: reads at 0, 5, 25 and 55 seconds.
 */
const STARTUP_BURST = [5_000, 20_000, 30_000];
const NEAR_WINDOW_MS = 15 * 60 * 1000;
const BACKOFF = [5_000, 10_000, 30_000, 60_000];

/**
 * Turn a raw probe result into what the dial shows: drop what the settings
 * exclude, collapse the same event appearing on several calendars, and sort
 * chronologically. Pure, so the filtering rules are testable on their own.
 *
 * Duplicates are keyed on start time plus a normalised title, which collapses
 * "Sprint Review" x7 and "SprintReview" into one entry. It cannot collapse the
 * same event under genuinely different titles, and nothing could.
 *
 * Invitations you declined are dropped outright, and so are events that have
 * ended since the last read (the read only fetches from "now" on, so they
 * linger until the next one).
 *
 * The calendar filter matters here and not only in the query: one probe serves
 * every dial by asking for the union of their selections, so each dial has to
 * narrow the result to its own calendars or it would see the other dials'.
 */
export function shapeEvents(raw: RawEvent[], cfg: Config, now: number): MergedEvent[] {
	const wanted = new Set(cfg.calendarIds);
	let kept = raw.filter(
		(e) => e.rsvp !== "declined" && e.end * 1000 > now && (wanted.has(e.calId) || e.calId === SAMPLE_CALENDAR),
	);
	if (cfg.hideFree) kept = kept.filter((e) => e.availability !== 1);
	if (!cfg.showRunning) kept = kept.filter((e) => e.start * 1000 > now);

	if (!cfg.dedupe) {
		return kept.map((e) => ({ ...e, mergedCount: 1 })).sort((a, b) => a.start - b.start);
	}

	const byKey = new Map<string, MergedEvent>();
	for (const e of kept) {
		const key = `${e.start}|${titleKey(e.title)}`;
		const hit = byKey.get(key);
		if (hit) {
			hit.mergedCount += 1;
			// The same event on two calendars: an answered copy outranks an unsure one.
			if (isUnsure(hit) && !isUnsure(e)) hit.rsvp = e.rsvp;
		} else byKey.set(key, { ...e, mergedCount: 1 });
	}
	return [...byKey.values()].sort((a, b) => a.start - b.start);
}

/**
 * The calendars a freshly placed dial or key starts with: the person's own,
 * not every calendar, which on a machine with delegated colleague calendars
 * surfaces other people's events. Own = not a delegated "Name (Name)" share,
 * and, unless `readOnly`, one you can write to. All-Day keys pass `readOnly`:
 * Birthdays and subscribed holiday calendars are read-only, and they are
 * what those keys are for. Falls back to everything when nothing qualifies.
 */
export function defaultCalendarIds(calendars: CalendarInfo[], { readOnly = false } = {}): string[] {
	const own = calendars.filter((c) => (readOnly || c.writable) && !/\(/.test(c.name));
	return (own.length > 0 ? own : calendars).map((c) => c.id);
}

/** Whether a dial or key still needs `initialSelection()`: a fresh one, or one saved before 1.0 with nothing ticked. */
export function needsSelection(cfg: Pick<Config, "configured" | "calendarIds" | "selectionVersion">): boolean {
	return !cfg.configured || (cfg.selectionVersion < 2 && cfg.calendarIds.length === 0);
}

/**
 * The calendars to save for a dial or key that `needsSelection()`, or
 * undefined when the calendar list is not available yet (no access). A
 * pre-1.0 empty selection showed every calendar, so it becomes every calendar.
 */
export function initialSelection(
	cfg: Pick<Config, "configured" | "calendarIds" | "selectionVersion">,
	calendars: CalendarInfo[],
	opts: { readOnly?: boolean } = {},
): string[] | undefined {
	if (calendars.length === 0) return undefined;
	if (!cfg.configured) return defaultCalendarIds(calendars, opts);
	return calendars.map((c) => c.id);
}

/**
 * What a dial or key shows, given the store's state: a configured one with no
 * calendars ticked says so instead of showing an empty calendar. Access and
 * start-up states come first; nothing can be chosen without access.
 */
export function viewKind(kind: StateKind, cfg: Pick<Config, "configured" | "calendarIds">): StateKind {
	switch (kind) {
		case "booting":
		case "needs-consent":
		case "requesting":
		case "denied":
		case "misconfigured":
			return kind;
	}
	return cfg.configured && cfg.calendarIds.length === 0 ? "no-calendars" : kind;
}

/**
 * With CALENDAR_DECK_SANDBOX=1 (the e2e run) the store never starts osascript:
 * every probe reports "access not yet granted", so tests neither read the real
 * calendar nor raise the permission prompt. Fixtures supply the events.
 */
const SANDBOX = process.env.CALENDAR_DECK_SANDBOX === "1";

export type Probe = Record<string, unknown> & { ok?: unknown; mode?: unknown };

/** Stands in for osascript in tests: answers one run of the calendar script, given its environment. */
export type ProbeRunner = (mode: string, env: Record<string, string | undefined>) => Promise<Probe>;

/**
 * Owns the EventKit child process: authorization state, the cache, the probe
 * cadence and duplicate collapsing. Deliberately one module — auth, cache and
 * cadence are a single state machine, and splitting them would only create
 * near-circular dependencies to express one switch.
 */
export class CalendarStore {
	readonly #scriptPath: string;
	readonly #log: Logger;
	/** Calendar ids per dial instance; the probe uses their union. */
	#selections = new Map<string, string[]>();
	#state: CalendarState = {
		kind: "booting",
		events: [],
		allDay: [],
		todayStart: 0,
		tomorrowStart: 0,
		tz: "UTC",
		stale: false,
		widened: false,
		lastProbeAt: 0,
	};
	#listeners = new Set<() => void>();
	#timer?: NodeJS.Timeout;
	#midnightTimer?: NodeJS.Timeout;
	#boundaryTimer?: NodeJS.Timeout;
	#inFlight?: Promise<void>;
	/** A settings change arrived during a probe that read the old calendars: read again after it. */
	#again = false;
	#requesting = false;
	#fixture = false;
	/** Who currently shows calendar data (the dial action, the key controller). */
	#viewers = new Set<string>();
	#started = false;
	#burstIndex = 0;
	#backoffIndex = -1;
	/** Offset applied to every clock read; dev-only, driven by the deep-link harness. */
	#clockOffsetMs = 0;
	/** Days of all-day events wanted, today included, per viewer; the probe reads the most. */
	#allDayReach = new Map<string, number>();
	/** Days of all-day events the last good probe read. */
	#allDayRead = 0;

	readonly #runner?: ProbeRunner;

	constructor(scriptPath: string, log: Logger, runner?: ProbeRunner) {
		this.#scriptPath = scriptPath;
		this.#log = log;
		this.#runner = runner;
	}

	now(): number {
		return Date.now() + this.#clockOffsetMs;
	}

	setClockOffset(ms: number): void {
		this.#clockOffsetMs = ms;
		this.#log.info(`clock offset set to ${ms}ms`);
		this.#emit();
	}

	getState(): Readonly<CalendarState> {
		return this.#state;
	}

	/**
	 * Which calendars this dial wants. One probe serves every dial by querying
	 * the union, and each dial then filters the result for itself — otherwise
	 * two dials would mean two osascript processes on every cadence tick.
	 */
	setSelection(instanceId: string, calendarIds: string[]): void {
		const before = this.#unionKey();
		this.#selections.set(instanceId, calendarIds);
		if (this.#unionKey() !== before) void this.refresh("settings");
		else this.#emit();
	}

	/** The union can only shrink, so what was last read still covers everyone left. */
	dropSelection(instanceId: string): void {
		this.#selections.delete(instanceId);
	}

	/**
	 * How many days of all-day events a viewer shows, today included; 0 when
	 * it shows none. All-day events are only read while some viewer wants
	 * them, so a deck without All-Day keys pays nothing for them.
	 */
	setAllDayReach(viewer: string, days: number): void {
		if (days > 0) this.#allDayReach.set(viewer, days);
		else this.#allDayReach.delete(viewer);
		if (this.#allDayDays() > this.#allDayRead) void this.refresh("settings");
	}

	#allDayDays(): number {
		return Math.max(0, ...this.#allDayReach.values());
	}

	/** Every calendar some dial or key shows. Empty when none has any ticked: then nothing is read. */
	#union(): string[] {
		const all = new Set<string>();
		for (const ids of this.#selections.values()) for (const id of ids) all.add(id);
		return [...all];
	}

	#unionKey(): string {
		return this.#union().sort().join(",");
	}

	onChange(cb: () => void): { dispose(): void } {
		this.#listeners.add(cb);
		return { dispose: () => this.#listeners.delete(cb) };
	}

	/**
	 * Stops the probe cadence entirely when nothing that shows calendar data is
	 * visible. Dials and keys report separately, so one disappearing does not
	 * stop the other.
	 */
	setVisible(visible: boolean, viewer = "dial"): void {
		if (visible) this.#viewers.add(viewer);
		else this.#viewers.delete(viewer);
		if (this.#viewers.size === 0) {
			for (const t of [this.#timer, this.#boundaryTimer, this.#midnightTimer]) clearTimeout(t);
			this.#timer = this.#boundaryTimer = this.#midnightTimer = undefined;
			return;
		}
		if (!this.#started) {
			this.#started = true;
			void this.refresh("start");
		}
		// Keys appearing one by one must not use up the startup burst between them.
		if (!this.#timer && !this.#inFlight) this.#schedule();
	}

	start(): void {
		if (!existsSync(this.#scriptPath)) {
			this.#log.error(`calendar script missing at ${this.#scriptPath}`);
			this.#set({ kind: "misconfigured", error: "script missing" });
			return;
		}
		this.#log.info(`calendar script: ${this.#scriptPath}`);
	}

	/**
	 * Coalesces concurrent callers onto one in-flight probe. With nothing on
	 * screen, only a press or a key appearing reads the calendar.
	 */
	refresh(reason: RefreshReason): Promise<void> {
		if (this.#fixture) return Promise.resolve();
		if (this.#state.kind === "misconfigured") return Promise.resolve();
		if (this.#requesting) return Promise.resolve();
		if (this.#viewers.size === 0 && !["start", "appear", "press"].includes(reason)) return Promise.resolve();
		if (this.#inFlight) {
			if (reason === "settings") this.#again = true;
			return this.#inFlight;
		}
		this.#inFlight = this.#probe(reason).finally(() => {
			this.#inFlight = undefined;
			if (this.#again) {
				this.#again = false;
				void this.refresh("settings");
			}
		});
		return this.#inFlight;
	}

	/**
	 * Raises the one TCC prompt this app ever gets, and reports what the user
	 * decided.
	 *
	 * `requestFullAccessToEventsWithCompletion:` does NOT reliably fire its
	 * completion block when the responsible parent is a GUI app — observed here
	 * as an osascript child spinning its run loop until the timeout while the
	 * grant had already landed in TCC. So the decision is detected by polling
	 * `authorizationStatusForEntityType`, which is instant and never prompts,
	 * and the request child is killed as soon as the user has answered.
	 */
	async requestAccess(): Promise<AuthStatus> {
		if (this.#requesting) return 0;

		// Already answered elsewhere (e.g. in System Settings)? Don't prompt.
		const pre = await this.#readStatus();
		if (pre !== 0) {
			await this.refresh("settings");
			return pre;
		}

		this.#requesting = true;
		this.#set({ kind: "requesting" });
		const child = this.#spawn("request", TIMEOUT_REQUEST);
		child.promise.catch(() => {
			/* killed or timed out; the poll below is what decides */
		});

		try {
			const deadline = Date.now() + REQUEST_BUDGET_MS;
			while (Date.now() < deadline) {
				await new Promise((r) => setTimeout(r, REQUEST_POLL_MS));
				const status = await this.#readStatus();
				if (status !== 0) {
					this.#log.info(`access request answered: status=${status}`);
					return status;
				}
			}
			this.#log.warn("access request not answered within the budget");
			return 0;
		} catch (err) {
			this.#log.error("access request failed", err);
			return 0;
		} finally {
			child.kill();
			this.#requesting = false;
			await this.refresh("settings");
		}
	}

	/** Instant and never prompts; returns 0 when it cannot be determined. */
	async #readStatus(): Promise<AuthStatus> {
		try {
			return Number((await this.#run("status", TIMEOUT_STATUS)).status) as AuthStatus;
		} catch (err) {
			this.#log.error("status probe failed", err);
			return 0;
		}
	}

	async listCalendars(): Promise<CalendarInfo[]> {
		try {
			const p = await this.#run("calendars", TIMEOUT_QUERY);
			if (p.ok !== true || !Array.isArray(p.calendars)) return [];
			return p.calendars as CalendarInfo[];
		} catch (err) {
			this.#log.error("listing calendars failed", err);
			return [];
		}
	}

	/**
	 * Dev-only: replace the state wholesale so the deep-link harness can test
	 * render paths. Freezes the probe cadence, otherwise the next probe would
	 * overwrite the fixture a second later. `releaseFixture()` resumes.
	 */
	injectState(state: Partial<CalendarState>): void {
		this.#fixture = true;
		this.#set(state);
	}

	/** Leaves fixture mode and goes back to live data. */
	async releaseFixture(): Promise<void> {
		this.#fixture = false;
		await this.refresh("settings");
	}

	// ---------------------------------------------------------------- internals

	/** Access is gone: forget what was read, so nothing chimes or shows from it. */
	#noAccess(status: AuthStatus): void {
		const kind = status === 0 ? "needs-consent" : "denied";
		if (kind === "needs-consent") this.#log.info("calendar access not yet granted — press the dial to request it");
		else this.#log.warn(`calendar access unavailable (EKAuthorizationStatus ${status})`);
		this.#set({ kind, events: [], allDay: [], stale: false });
	}

	async #probe(reason: RefreshReason): Promise<void> {
		try {
			// Nothing ticked anywhere: nothing to read, only whether access is there.
			if (this.#union().length === 0) {
				const status = Number((await this.#run("status", TIMEOUT_STATUS)).status) as AuthStatus;
				if (status !== 3) this.#noAccess(status);
				else this.#set({ kind: "no-calendars", events: [], allDay: [], stale: false });
				return;
			}

			// The query checks access itself: one osascript per probe, not two.
			const p = await this.#run("query", TIMEOUT_QUERY);
			if (p.ok !== true && p.reason === "not-authorized") {
				this.#noAccess(Number(p.status) as AuthStatus);
				return;
			}
			if (p.ok !== true) {
				if (p.reason === "no-matching-calendars") {
					this.#set({ kind: "no-calendars", events: [], allDay: [], stale: false });
					return;
				}
				throw new Error(`probe rejected: ${String(p.reason ?? "unknown")}`);
			}
			if (!Array.isArray(p.events) || !Number.isFinite(Number(p.todayStart))) {
				throw new Error("probe payload malformed");
			}

			const raw = (p.events as RawEvent[]).filter(
				(e) => Number.isFinite(e.start) && Number.isFinite(e.end) && typeof e.id === "string",
			);
			const events = this.#shape(raw);
			const allDay = (Array.isArray(p.allDay) ? (p.allDay as AllDayEvent[]) : [])
				.filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end) && typeof e.id === "string")
				.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
			this.#allDayRead = Number(p.allDayDays) || 0;
			this.#backoffIndex = -1;
			this.#set({
				kind: events.length === 0 ? "empty" : "ready",
				events,
				allDay,
				todayStart: Number(p.todayStart),
				tomorrowStart: Number(p.tomorrowStart) || Number(p.todayStart) + 86_400,
				tz: typeof p.tz === "string" ? p.tz : "UTC",
				widened: p.widened === true,
				stale: false,
				lastProbeAt: Date.now(),
				error: undefined,
			});
			this.#log.debug(`probe(${reason}): ${events.length} events, widened=${p.widened}`);
			// Node keeps the time zone it started in; All-Day keys count days in
			// local time, so follow the Mac when it moves (travel).
			if (typeof p.tz === "string" && p.tz && p.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone) {
				this.#log.info(`time zone is now ${p.tz}`);
				process.env.TZ = p.tz;
			}
			this.#armMidnight();
			this.#armBoundary();
		} catch (err) {
			this.#onProbeError(err, reason);
		} finally {
			this.#schedule();
		}
	}

	#onProbeError(err: unknown, reason: RefreshReason): void {
		const code = (err as NodeJS.ErrnoException | undefined)?.code;
		if (code === "ENOENT") {
			this.#log.error(`osascript or script not found (${this.#scriptPath})`, err);
			this.#set({ kind: "misconfigured", error: "script missing" });
			return;
		}
		this.#backoffIndex = Math.min(this.#backoffIndex + 1, BACKOFF.length - 1);
		this.#log.error(`probe(${reason}) failed`, err);
		// A failed probe never clobbers a good cache.
		if (this.#state.events.length > 0) {
			this.#set({ stale: true, error: String(err) });
		} else {
			this.#set({ kind: "error", stale: true, error: String(err) });
		}
	}

	/**
	 * The store only sorts. Filtering and duplicate collapsing are per dial, so
	 * they happen where the settings live — see shapeEvents().
	 */
	#shape(raw: RawEvent[]): MergedEvent[] {
		return [...raw].map((e) => ({ ...e, mergedCount: 1 })).sort((a, b) => a.start - b.start);
	}

	#set(patch: Partial<CalendarState>): void {
		this.#state = { ...this.#state, ...patch };
		this.#emit();
	}

	#emit(): void {
		for (const cb of this.#listeners) {
			try {
				cb();
			} catch (err) {
				this.#log.error("state listener threw", err);
			}
		}
	}

	#schedule(): void {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		if (this.#viewers.size === 0 || this.#state.kind === "misconfigured") return;
		this.#timer = setTimeout(() => void this.refresh("cadence"), this.#interval());
		this.#timer.unref?.();
	}

	#interval(): number {
		if (this.#backoffIndex >= 0) return BACKOFF[this.#backoffIndex]!;
		if (this.#burstIndex < STARTUP_BURST.length) return STARTUP_BURST[this.#burstIndex++]!;
		const { kind, events } = this.#state;
		if (kind === "empty" || kind === "no-calendars") return CADENCE_EMPTY;
		// The next start ahead, not an event already running: that would keep
		// the fast cadence on for as long as anything runs. Boundary timers
		// cover the ends.
		const now = this.now();
		const next = events.find((e) => e.start * 1000 > now && e.rsvp !== "declined");
		if (!next) return events.length > 0 ? CADENCE_IDLE : CADENCE_EMPTY;
		return next.start * 1000 - now <= NEAR_WINDOW_MS ? CADENCE_NEAR : CADENCE_IDLE;
	}

	/** The "tomorrow"/"in 3 d" labels go stale at local midnight. */
	#armMidnight(): void {
		clearTimeout(this.#midnightTimer);
		const nextMidnight = (this.#state.tomorrowStart || this.#state.todayStart + 86_400) * 1000 + 2_000;
		const delay = nextMidnight - this.now();
		if (delay <= 0 || delay > 36 * 3600 * 1000) return;
		this.#midnightTimer = setTimeout(() => void this.refresh("midnight"), delay);
		this.#midnightTimer.unref?.();
	}

	/**
	 * An event becoming "running", or ending, changes the list without anything
	 * else happening — especially with showRunning off, where it must drop out
	 * the moment it starts. Wake up on those two instants instead of waiting for
	 * the cadence.
	 */
	#armBoundary(): void {
		clearTimeout(this.#boundaryTimer);
		const now = this.now();
		// Every event's edges, not just the first's: an overlapping event
		// starting or ending changes the list (and chimes) just the same.
		const edges = this.#state.events
			.flatMap((e) => [e.start * 1000 + 1_000, e.end * 1000 + 1_000])
			.filter((t) => t > now);
		if (edges.length === 0) return;
		const delay = Math.min(...edges) - now;
		if (delay > 12 * 3600 * 1000) return;
		this.#boundaryTimer = setTimeout(() => void this.refresh("boundary"), delay);
		this.#boundaryTimer.unref?.();
	}

	#run(mode: string, timeout: number): Promise<Probe> {
		return this.#spawn(mode, timeout).promise;
	}

	#spawn(mode: string, timeout: number): { promise: Promise<Probe>; kill: () => void } {
		if (SANDBOX) {
			const answer = mode === "status" ? { ok: true, mode, status: 0 } : { ok: false, mode, status: 0, reason: "not-authorized" };
			return { promise: Promise.resolve(answer), kill: () => {} };
		}
		const env: NodeJS.ProcessEnv = { ...(this.#runner ? {} : process.env), CALX_MODE: mode };
		if (mode === "query") {
			env.CALX_DAYS = "7";
			env.CALX_MAX = "60";
			env.CALX_CALENDARS = this.#union().join(",");
			const allDayDays = this.#allDayDays();
			if (allDayDays > 0) env.CALX_ALLDAY_DAYS = String(allDayDays);
		}
		if (this.#runner) return { promise: this.#runner(mode, env), kill: () => {} };
		let child: ReturnType<typeof execFile> | undefined;
		const promise = new Promise<Probe>((resolve, reject) => {
			child = execFile(
				OSASCRIPT,
				["-l", "JavaScript", this.#scriptPath],
				{ env, timeout, maxBuffer: 8 * 1024 * 1024, killSignal: "SIGKILL" },
				(err, stdout, stderr) => {
					const out = stdout.trim();
					if (out === "") {
						// Empty stdout with non-empty stderr is the classic JXA syntax error.
						const detail = stderr.trim().slice(0, 500);
						reject(
							Object.assign(new Error(`osascript produced no output: ${detail || err?.message || "unknown"}`), {
								code: (err as NodeJS.ErrnoException | null)?.code,
							}),
						);
						return;
					}
					try {
						const parsed = JSON.parse(out) as Probe;
						if (typeof parsed !== "object" || parsed === null) throw new Error("not an object");
						resolve(parsed);
					} catch (parseErr) {
						reject(new Error(`unparsable probe output: ${String(parseErr)}`));
					}
				},
			);
		});
		return {
			promise,
			kill: () => {
				if (child && child.exitCode === null && !child.killed) child.kill("SIGKILL");
			},
		};
	}
}
